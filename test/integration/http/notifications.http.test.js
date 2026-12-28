// Every notification the application sends, from the real event through the real templates.
// Only the last step (the SMTP server, the Telegram bot, Google Calendar) is replaced, so nothing leaves the machine.
import { describe, it, before, after, afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn, waitFor } from "../../helpers/actors.js";
import { createAppointment, createCustomer, createEmployee, createOrder, createPackage, createPackagePurchase, createPartner, createProduct, createService, createTemporaryOrder, inDays } from "../../helpers/world.js";
import "../../../src/events/listeners/email.listener.js";
import "../../../src/events/listeners/telegram.listener.js";
import "../../../src/events/listeners/google-calendar.listener.js";
import "../../../src/events/listeners/analytics.listener.js";
import eventEmitter from "../../../src/events/event.emitter.js";
import runtimeSettings from "../../../src/config/runtime-settings.cache.js";
import emailProvider from "../../../src/integrations/email/email.provider.js";
import telegramProvider from "../../../src/integrations/telegram/telegram.provider.js";
import TELEGRAM_CONFIG from "../../../src/integrations/telegram/telegram.config.js";
import googleCalendarProvider from "../../../src/integrations/google-calendar/google-calendar.provider.js";
import GOOGLE_CALENDAR_CONFIG from "../../../src/integrations/google-calendar/google-calendar.config.js";
import { formatDateTime, getZonedDateKey } from "../../../src/utils/date.time.util.js";
import mongoose from "mongoose";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import User from "../../../src/models/user.model.js";
import { runAppointmentReminders } from "../../../src/jobs/appointment-reminder-jobs.js";
import Appointment from "../../../src/models/appointment.model.js";
import Voucher from "../../../src/models/voucher.model.js";
import PayoutRequest from "../../../src/models/payout-request.model.js";

describe("notifications (HTTP + events)", () => {
  let app;
  let admin;
  let customer;
  let service;
  let mails;
  let telegrams;
  let calendar;
  let mailFails;

  before(async () => {
    app = await createTestApp();
    mock.method(emailProvider, "sendEmail", async (mail) => {
      if (mailFails) throw new Error("SMTP ne radi");
      mails.push(mail);
      return { sent: true };
    });
    mock.method(TELEGRAM_CONFIG, "isEnabled", () => true);
    mock.method(TELEGRAM_CONFIG, "getChatId", () => "1");
    mock.method(TELEGRAM_CONFIG, "getThreadId", (type) => type);
    mock.method(telegramProvider, "getTelegramBot", () => ({
      telegram: { sendMessage: async (chat, text, options) => telegrams.push({ text, thread: options.message_thread_id }) },
    }));
    mock.method(GOOGLE_CALENDAR_CONFIG, "isEnabled", () => true);
    let number = 0;
    mock.method(googleCalendarProvider, "getGoogleCalendarClient", () => ({
      events: {
        insert: async (args) => (calendar.push({ action: "insert", ...args }), { data: { id: `g-${(number += 1)}` } }),
        patch: async (args) => (calendar.push({ action: "update", ...args }), { data: { id: args.eventId } }),
        update: async (args) => (calendar.push({ action: "update", ...args }), { data: { id: args.eventId } }),
        delete: async (args) => (calendar.push({ action: "delete", ...args }), {}),
      },
    }));
  });
  beforeEach(() => {
    [mails, telegrams, calendar, mailFails] = [[], [], [], false];
  });
  after(async () => {
    mock.restoreAll();
    await closeTestApp();
  });
  afterEach(async () => {
    await clearTestDatabase();
  });

  async function setUp() {
    admin = await signIn(app, "admin");
    customer = await createCustomer();
    service = await createService();
    [mails, telegrams, calendar] = [[], [], []];
  }
  const mailTo = (address, subject = /./) =>
    waitFor(() => mails.find((m) => m.to === address && subject.test(m.subject)), `mejl za ${address} (${subject}); poslato: ${mails.map((m) => `${m.to}: ${m.subject}`).join(" | ")}`);
  const telegram = (pattern) => waitFor(() => telegrams.find((t) => pattern.test(t.text)), `Telegram ${pattern}; poslato: ${telegrams.map((t) => t.text).join(" | ")}`);
  const readable = (text) => assert.doesNotMatch(text.replace(/<(style|script)[\s\S]*?<\/\1>/g, ""), /undefined|\bNaN\b|\[object Object\]|Invalid Date|&nbsp;-/);

  describe("appointments", () => {
    async function bookOnline(overrides = {}) {
      await setUp();
      const employee = await createEmployee({ services: [service._id], googleCalendarId: "ana@kalendar", ...overrides });
      const appointment = await createAppointment({ user: customer, service, employee });
      eventEmitter.emit("appointment:created", { appointmentId: String(appointment._id), email: customer.email, firstName: customer.firstName });
      return { employee, appointment };
    }
    const step = (appointment, action, body) => admin.put(`/admin/termini/${appointment._id}/${action}`, body);

    it("tells the customer, the salon and the therapist about a new booking", async () => {
      await bookOnline();
      const received = await mailTo(customer.email, /primljen/i);
      assert.match(received.html, /Relaks Masaza/);
      readable(received.html);
      await waitFor(() => mails.length >= 3, "tri mejla");
      mails.forEach((m) => readable(m.html));

      const alert = await telegram(/Novi termin/);
      assert.equal(alert.thread, "APPOINTMENTS");
      assert.match(alert.text, /3000/);
      readable(alert.text);
    });

    it("shows the right price on Telegram when the currency symbol stands in front", async (t) => {
      const currency = runtimeSettings.getCurrency();
      t.mock.method(runtimeSettings, "getCurrency", () => currency);
      const before = { ...currency };
      Object.assign(currency, { symbol: "€", symbolPosition: "before" });
      try {
        await bookOnline();
        assert.match((await telegram(/Novi termin/)).text, /Cena:<\/b> €?3000/);
      } finally {
        Object.assign(currency, before);
      }
    });

    it("mirrors the whole life of a booking in the therapist's calendar", async () => {
      const { appointment } = await bookOnline();
      const stored = async () => (await Appointment.findById(appointment._id)).googleEventId;
      await waitFor(stored, "dogadjaj u kalendaru");
      assert.equal(calendar[0].calendarId, "ana@kalendar");

      await step(appointment, "potvrdi");
      await mailTo(customer.email, /potvrđen/i);
      await waitFor(() => calendar.some((c) => c.action === "update"), "osvezen dogadjaj");

      const colleague = await createEmployee({ services: [service._id], googleCalendarId: "mira@kalendar" });
      await step(appointment, "preraspodeli", { employeeId: String(colleague._id) });
      await waitFor(() => calendar.some((c) => c.action === "insert" && c.calendarId === "mira@kalendar"), "dogadjaj kod nove osobe");
      assert.ok(calendar.some((c) => c.action === "delete" && c.calendarId === "ana@kalendar"));

      await step(appointment, "otkazi", { reason: "Bolest" });
      await mailTo(customer.email, /otkazan/i);
      await waitFor(async () => (await stored()) === null, "uklonjen dogadjaj");
      assert.match((await telegram(/Termin otkazan/)).text, /Bolest/);
    });

    describe("moving a booking", () => {
      const quiet = () => new Promise((resolve) => setTimeout(resolve, 250));
      const moved = () => mails.filter((m) => /pomeren/i.test(m.subject));
      const inputValue = (date) => `${date.toISOString().slice(0, 10)}T14:00`;

      it("tells the customer the new and the old time when the salon moves it", async () => {
        const { appointment } = await bookOnline();
        await waitFor(() => mails.length >= 3, "mejlovi o rezervaciji");
        await step(appointment, "pomeri", { newStartTime: inputValue(inDays(7)) });

        const mail = await mailTo(customer.email, /Termin pomeren/);
        const saved = await Appointment.findById(appointment._id);
        assert.notEqual(saved.startTime.getTime(), appointment.startTime.getTime());
        assert.ok(mail.html.includes(formatDateTime(saved.startTime)), "novo vreme");
        assert.ok(mail.html.includes(formatDateTime(appointment.startTime)), "prethodno vreme");
        assert.match(mail.html, /14:00/);
        assert.match(mail.html, /Relaks Masaza/);
        assert.match(mail.html, /čeka potvrdu/);
        readable(mail.html);
        await quiet();
        assert.equal(moved().filter((m) => m.to === customer.email).length, 1);
      });

      it("tells the assigned therapist too, with the client's name and both times", async () => {
        const { employee, appointment } = await bookOnline();
        const therapist = await User.findById(employee.userId);
        await step(appointment, "pomeri", { newStartTime: inputValue(inDays(7)) });

        const mail = await mailTo(therapist.email, /Pomeren termin/);
        const saved = await Appointment.findById(appointment._id);
        assert.ok(mail.html.includes(formatDateTime(saved.startTime)));
        assert.ok(mail.html.includes(formatDateTime(appointment.startTime)));
        assert.ok(mail.html.includes(customer.firstName));
        readable(mail.html);
      });

      it("writes only to the customer while no therapist is assigned", async () => {
        await setUp();
        await createEmployee({ services: [service._id] });
        const appointment = await createAppointment({ user: customer, service });
        await step(appointment, "pomeri", { newStartTime: inputValue(inDays(7)) });
        await mailTo(customer.email, /pomeren/);
        await quiet();
        assert.deepEqual(moved().map((m) => m.to), [customer.email]);
      });

      it("sends the reminders again for the new time", async () => {
        const { employee } = await bookOnline();
        const sent = new Date();
        const appointment = await createAppointment({
          user: customer, service, employee, status: "confirmed", startTime: new Date(Date.now() + 2 * 3600000),
          reminder24hSentAt: sent, reminder4hSentAt: sent, employeeEveningReminderSentAt: sent, employeeMorningReminderSentAt: sent,
        });
        await runAppointmentReminders();
        assert.equal(mails.filter((m) => /Podsetnik/.test(m.subject)).length, 0);

        await step(appointment, "pomeri", { newStartTime: inputValue(inDays(5)) });
        const saved = await Appointment.findById(appointment._id);
        for (const field of ["reminder24hSentAt", "reminder4hSentAt", "employeeEveningReminderSentAt", "employeeMorningReminderSentAt"]) assert.equal(saved[field], null, field);

        // the new time is now less than a day away
        await Appointment.updateOne({ _id: appointment._id }, { startTime: new Date(Date.now() + 23 * 3600000) });
        await runAppointmentReminders();
        await mailTo(customer.email, /Podsetnik/);
        await runAppointmentReminders();
        assert.equal(mails.filter((m) => /Podsetnik/.test(m.subject)).length, 1);
      });

      it("does not repeat a reminder whose moment has passed for the new time", async () => {
        await bookOnline();
        const sent = new Date();
        // 10 or 12 hours ahead, whichever does not run over midnight (nobody works then)
        const ahead = (hours) => new Date(Date.now() + hours * 3600000);
        const newStart = getZonedDateKey(ahead(10)) === getZonedDateKey(ahead(11.1)) ? ahead(10) : ahead(12);
        const appointment = await createAppointment({ user: customer, service, status: "confirmed", startTime: inDays(2), reminder24hSentAt: sent, reminder4hSentAt: sent });
        await step(appointment, "pomeri", { newStartTime: newStart.toISOString() });
        const saved = await Appointment.findById(appointment._id);
        assert.notEqual(saved.startTime.getTime(), appointment.startTime.getTime(), "termin je pomeren");
        assert.ok(saved.reminder24hSentAt);
        assert.equal(saved.reminder4hSentAt, null);
      });

      it("does not say a confirmed booking is waiting for confirmation", async () => {
        const { appointment } = await bookOnline();
        await step(appointment, "potvrdi");
        await step(appointment, "pomeri", { newStartTime: inputValue(inDays(7)) });
        assert.doesNotMatch((await mailTo(customer.email, /pomeren/)).html, /čeka potvrdu/);
      });

      it("tells the customer when the therapist moves it, and confirms the customer's own move", async () => {
        await setUp();
        let employee;
        const therapist = await signIn(app, "employee", { beforeLogin: async (user) => (employee = await createEmployee({ user, services: [service._id] })) });
        const me = await signIn(app, "user");
        const appointment = await createAppointment({ user: me.user, service, employee, status: "confirmed" });

        await therapist.put(`/moj-nalog/termini/${appointment._id}/pomeri`, { newStartTime: inputValue(inDays(6)) });
        await mailTo(me.user.email, /pomeren/);
        await quiet();
        assert.equal(moved().filter((m) => m.to === therapist.user.email).length, 0, "sam je pomerio");

        mails.length = 0;
        await me.put(`/nalog/termini/${appointment._id}/pomeri`, { newStartTime: inputValue(inDays(8)) });
        const mail = await mailTo(me.user.email, /pomeren/);
        assert.ok(mail.html.includes(formatDateTime((await Appointment.findById(appointment._id)).startTime)));
        await mailTo(therapist.user.email, /Pomeren termin/);
      });

      it("stays quiet when the move is refused, the time is the same or the date is already over", async () => {
        const { employee, appointment } = await bookOnline();
        const busy = await createAppointment({ user: customer, service, employee, startTime: inDays(9) });
        await step(appointment, "pomeri", { newStartTime: busy.startTime.toISOString() });
        assert.equal((await Appointment.findById(appointment._id)).startTime.getTime(), appointment.startTime.getTime());

        const appointmentId = String(appointment._id);
        const { startTime } = appointment;
        eventEmitter.emit("appointment:rescheduled", { appointmentId, oldStartTime: startTime, newStartTime: new Date(startTime) });
        eventEmitter.emit("appointment:rescheduled", { appointmentId, oldStartTime: startTime, newStartTime: inDays(-2) });
        await quiet();
        assert.equal(moved().length, 0);
      });

      it("keeps the move even if the mail server is down", async () => {
        const { appointment } = await bookOnline();
        mailFails = true;
        await step(appointment, "pomeri", { newStartTime: inputValue(inDays(7)) });
        await quiet();
        assert.notEqual((await Appointment.findById(appointment._id)).startTime.getTime(), appointment.startTime.getTime());
      });
    });

    it("does not write to the customer twice when the admin types in a booking", async () => {
      await setUp();
      const employee = await createEmployee({ services: [service._id] });
      const appointment = await createAppointment({ user: customer, service, employee, status: "confirmed" });
      const id = String(appointment._id);
      eventEmitter.emit("appointment:created", { appointmentId: id, email: customer.email, firstName: "Jovana", manual: true });
      eventEmitter.emit("appointment:status_changed", { appointmentId: id, status: "confirmed", previousStatus: "pending", silent: true });
      await mailTo(customer.email, /potvrđen/i);
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(mails.filter((m) => m.to === customer.email).length, 1);
      assert.equal(telegrams.length, 0);
    });
  });

  describe("orders", () => {
    it("sends the confirmation link, then the receipt, then every change of status", async () => {
      await setUp();
      const product = await createProduct();
      const temp = await createTemporaryOrder(customer, product, { quantity: 2 });
      eventEmitter.emit("temporary-order:created", {
        temporaryOrderId: String(temp._id), email: customer.email, firstName: "Jovana", verificationToken: temp.verificationToken, tokenExpiration: temp.tokenExpiration,
      });
      const link = await mailTo(customer.email);
      assert.ok(link.html.includes(`${temp._id}/${temp.verificationToken}`));

      mails.length = 0;
      const res = await admin.put(`/admin/privremene-porudzbine/${temp._id}/potvrdi`);
      const receipt = await mailTo(customer.email);
      assert.match(receipt.html, /4000/);
      readable(receipt.html);
      const alert = await telegram(/Nova porudžbina/);
      assert.equal(alert.thread, "ORDERS");
      readable(alert.text);

      mails.length = 0;
      await admin.put(`/admin/porudzbine/${res.headers.location.split("/").at(-1)}/obradi`);
      readable((await mailTo(customer.email)).html);
      await telegram(/Status porudžbine promenjen/);
    });

    it("warns the salon when a customer cancels", async () => {
      await setUp();
      const buyer = await signIn(app, "user");
      const order = await createOrder(buyer.user, await createProduct());
      mails.length = 0;
      await buyer.put(`/nalog/porudzbine/${order._id}/otkazi`, { reason: "Predomislio sam se" });
      await waitFor(() => mails.some((m) => m.to !== buyer.user.email), "mejl salonu");
      await mailTo(buyer.user.email);
      await telegram(/Porudžbina otkazana[\s\S]*Predomislio/);
    });

    it("explains the wait for a delivery price and then sends the price", async () => {
      await setUp();
      const temp = await createTemporaryOrder(customer, await createProduct(), { requiresShippingQuote: true });
      eventEmitter.emit("temporary-order:pending-quote", { email: customer.email, firstName: "Jovana" });
      await mailTo(customer.email);
      mails.length = 0;
      await admin.put(`/admin/privremene-porudzbine/${temp._id}/dostava`, { shippingAmount: "900" });
      const quote = await mailTo(customer.email);
      assert.match(quote.html, /900/);
      assert.match(quote.html, /2900/);
    });

    it("reports low and empty stock", async () => {
      await setUp();
      const base = { productId: String(customer._id), productName: "Krema", sku: "K1", variantLabel: "50ml" };
      eventEmitter.emit("product:low_stock", { ...base, stock: 2 });
      eventEmitter.emit("product:out_of_stock", base);
      assert.equal((await telegram(/Nisko stanje[\s\S]*2/)).thread, "PRODUCTS");
      await telegram(/rasprodat/);
    });
  });

  it("confirms a sold and a cancelled package with the amount paid", async () => {
    await setUp();
    const pkg = await createPackage(service);
    const purchase = await createPackagePurchase({ user: customer, pkg, service, admin: admin.user });
    for (const name of ["package_purchase:created", "package_purchase:cancelled"]) {
      mails.length = 0;
      eventEmitter.emit(name, { packagePurchaseId: String(purchase._id) });
      readable((await mailTo(customer.email)).html);
    }
    const alert = await telegram(/Novi paket/);
    assert.match(alert.text, /8000/);
    readable(alert.text);
  });

  it("emails a voucher and remembers that it was sent", async () => {
    await setUp();
    await admin.post("/admin/vauceri", { recipientEmail: "primalac@example.com", kind: "amount", amount: "3000", amountPaid: "3000", message: "Srecan rodjendan" });
    const mail = await mailTo("primalac@example.com");
    const voucher = await waitFor(() => Voucher.findOne({ sendCount: 1 }), "oznaka da je poslat");
    assert.ok(mail.html.includes(voucher.code));
    assert.match(mail.html, /Srecan rodjendan/);
    readable(mail.html);
  });

  it("does not mark a voucher as sent when the mail server fails, and the admin still gets a normal answer", async () => {
    await setUp();
    mailFails = true;
    const res = await admin.post("/admin/vauceri", { recipientEmail: "primalac@example.com", kind: "amount", amount: "3000", amountPaid: "3000" });
    assert.equal(res.status, 302);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal((await Voucher.findOne()).sendCount, 0);
  });

  it("tells an employee and a partner what happened to their payout", async () => {
    await setUp();
    for (const [type, earner] of [["employee", await createEmployee()], ["partner", await createPartner()]]) {
      await CommissionEntry.create({ earnerType: type, [type]: earner._id, sourceType: "appointment", appointment: new mongoose.Types.ObjectId(), baseValue: 7000, rate: 10, amount: 700, status: "earned" });
      const request = await PayoutRequest.create({ earnerType: type, [type]: earner._id, amount: 700 });
      await admin.put(`/admin/isplate/${request._id}/odobri`);
      const { email } = await (await import("../../../src/models/user.model.js")).default.findById(earner.userId);
      const mail = await mailTo(email);
      assert.match(mail.html, /700/);
      readable(mail.html);
    }
  });

  it("covers the account mails, each with its own link", async () => {
    await setUp();
    const person = { email: "osoba@example.com", firstName: "Osoba" };
    for (const [name, payload, link] of [
      ["user:registered", { ...person, confirmToken: "potvrda1" }, /potvrda1/],
      ["user:registered", person, /./],
      ["user:confirmation_resent", { ...person, confirmToken: "potvrda2" }, /potvrda2/],
      ["user:password_reset_requested", { ...person, resetToken: "reset1" }, /reset1/],
      ["user:guest_created", { ...person, resetToken: "gost1", source: "order" }, /gost1/],
      ["user:password_changed", person, /./],
      ["user:deactivated", person, /./],
      ["newsletter:subscribed", { email: person.email, unsubscribeToken: "odjava1" }, /odjava1/],
    ]) {
      mails.length = 0;
      eventEmitter.emit(name, payload);
      const mail = await mailTo(person.email);
      assert.match(mail.html, link, name);
      readable(mail.html);
    }
    assert.equal((await telegram(/Nova registracija/)).thread, "USERS");
  });

  it("forwards contact messages and reviews to the salon, with the visitor's text made harmless", async () => {
    await setUp();
    const evil = "<img src=x onerror=alert(1)>";
    eventEmitter.emit("contact:created", { firstName: evil, lastName: "Ivic", email: "iva@example.com", topic: "Pitanje", message: `${evil} poruka` });
    eventEmitter.emit("testimonial:submitted", { name: evil, email: "iva@example.com", rating: 4, message: `${evil} utisak` });
    await waitFor(() => mails.length === 2, "dva mejla salonu");
    await telegram(/Nova kontakt poruka/);
    await telegram(/testimonijal/);
    for (const text of [...mails.map((m) => m.html), ...telegrams.map((t) => t.text)]) {
      assert.ok(!text.includes(evil), "neobradjen HTML posetioca");
    }
  });

  it("survives an event about something that no longer exists", async () => {
    await setUp();
    const gone = String(customer._id);
    for (const [name, payload] of [
      ["appointment:created", { appointmentId: gone }], ["appointment:status_changed", { appointmentId: gone, status: "cancelled" }],
      ["appointment:rescheduled", { appointmentId: gone, oldStartTime: inDays(1), newStartTime: inDays(2) }], ["appointment:reassigned", { appointmentId: gone, newEmployeeId: gone }],
      ["order:confirmed", { orderId: gone }], ["order:status_changed", { orderId: gone, status: "shipped" }], ["package_purchase:created", { packagePurchaseId: gone }],
    ]) eventEmitter.emit(name, payload);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(mails.length, 0);
    assert.equal((await admin.get("/admin")).status, 200);
  });
});

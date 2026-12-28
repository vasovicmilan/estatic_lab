import { describe, it, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import mongoose from "mongoose";
import sharp from "sharp";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { seedWorld, createAppointment, createCustomer, createEmployee, inDays } from "../../helpers/world.js";
import { signIn } from "../../helpers/actors.js";

process.env.MATERIALS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "estetik-materijali-"));

const model = (name) => mongoose.model(name);
const reload = (name, doc) => model(name).findById(doc._id).lean();

describe("admin actions (HTTP)", () => {
  let app;
  let admin;
  let world;
  let mails;

  before(async () => {
    app = await createTestApp();
    const { default: emailProvider } = await import("../../../src/integrations/email/email.provider.js");
    mock.method(emailProvider, "sendEmail", async (mail) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (mail.to === "pukne@example.com") throw new Error("SMTP");
      mails.push(mail);
      return { success: true };
    });
  });
  after(async () => {
    mock.restoreAll();
    fs.rmSync(process.env.MATERIALS_DIR, { recursive: true, force: true });
    await closeTestApp();
  });
  beforeEach(async () => {
    await clearTestDatabase();
    mails = [];
    admin = await signIn(app, "admin");
    world = await seedWorld({ admin: admin.user });
  });

  describe("appointments in the panel", () => {
    const act = (appointment, action, body) => admin.put(`/admin/termini/${appointment._id}/${action}`, body);
    const at = (startTime, overrides) => createAppointment({ user: world.customer, service: world.service, employee: world.employee, startTime, ...overrides });

    it("marks a missed appointment, and can reopen it while the time is still free", async () => {
      const missed = await at(inDays(-1), { status: "confirmed" });
      await act(missed, "nije-se-pojavio", { note: "Nije se javila" });
      assert.equal((await reload("Appointment", missed)).status, "no_show");

      const cancelled = await at(inDays(5), { status: "confirmed" });
      await act(cancelled, "otkazi", { reason: "Bolest" });
      await act(cancelled, "ponovo-otvori");
      assert.equal((await reload("Appointment", cancelled)).status, "pending");

      await act(cancelled, "otkazi", { reason: "Opet" });
      await at(inDays(5));
      await act(cancelled, "ponovo-otvori");
      assert.equal((await reload("Appointment", cancelled)).status, "cancelled");
    });

    it("moves an appointment to the salon's local time, but not onto a taken one", async () => {
      const appointment = await at(inDays(5));
      await at(inDays(6, 14));
      const day = (n) => inDays(n).toISOString().slice(0, 10);
      await act(appointment, "pomeri", { newStartTime: `${day(7)}T12:00` });
      const moved = await reload("Appointment", appointment);
      assert.equal(new Intl.DateTimeFormat("sv", { timeZone: "Europe/Belgrade", dateStyle: "short", timeStyle: "short" }).format(moved.startTime), `${day(7)} 12:00`);
      assert.equal(moved.endTime - moved.startTime, 60 * 60000);
      for (const newStartTime of [inDays(6, 14).toISOString(), "besmislica"]) {
        await act(appointment, "pomeri", { newStartTime });
        assert.equal((await reload("Appointment", appointment)).startTime.getTime(), moved.startTime.getTime(), newStartTime);
      }
    });

    it("refuses steps that make no sense for the current status", async () => {
      const wrong = [];
      for (const [status, action] of [["completed", "otkazi"], ["completed", "potvrdi"], ["cancelled", "zavrsi"], ["rejected", "potvrdi"], ["pending", "ponovo-otvori"], ["completed", "pomeri"], ["cancelled", "preraspodeli"]]) {
        const appointment = await at(inDays(10 + wrong.length), { status });
        await act(appointment, action, { reason: "x", newStartTime: inDays(9).toISOString(), employeeId: String(world.employee._id) });
        const after = await reload("Appointment", appointment);
        if (after.status !== status || after.startTime.getTime() !== appointment.startTime.getTime()) wrong.push(`${status} + ${action} -> ${after.status}`);
        await model("Appointment").deleteOne({ _id: appointment._id });
      }
      assert.deepEqual(wrong, []);
    });

    it("tells the manual booking form whether the customer has a package to use", async () => {
      const check = (existingUserId, servicePackageId = world.service.packages[0]._id) => admin.post("/admin/termini/rucno-kreiranje/proveri-paket", { existingUserId: String(existingUserId), servicePackageId: String(servicePackageId) });
      assert.deepEqual((await check(world.customer._id)).body, { usable: true, packagePurchaseId: String(world.packagePurchase._id), preostaloSeansi: 3 });
      assert.equal((await check((await createCustomer())._id)).body.usable, false);
      assert.equal((await check("nije-id")).body.usable ?? false, false);
    });

    it("the API does the same with the same rules", async () => {
      const api = await admin.api();
      const other = await createEmployee({ services: [world.service._id] });
      const appointment = await at(inDays(5));
      const url = `/admin/appointments/${appointment._id}`;
      assert.equal((await api.put(`${url}/confirm`, {})).status, 200);
      assert.equal((await api.put(`${url}/reassign`, { employeeId: String(other._id) })).status, 200);
      assert.equal(String((await reload("Appointment", appointment)).assignedTo), String(other._id));
      assert.equal((await api.put(`${url}/cancel`, { reason: "Bolest" })).status, 200);
      assert.equal((await api.put(`${url}/complete`, {})).status, 400);
      assert.equal((await api.put(`${url}/confirm`, {})).status, 400);
    });
  });

  describe("newsletter campaigns", () => {
    const subscribe = (email, extra) => model("NewsLetter").create({ email, unsubscribeToken: `t-${email}`, ...extra });
    const send = () => admin.put(`/admin/newsletter/kampanje/${world.campaign._id}/posalji`);

    it("goes to every subscriber once, never to those who left, with a personal way out", async () => {
      await subscribe("odjavljen@example.com", { status: "unsubscribed" });
      await subscribe("pukne@example.com");
      await send();
      assert.deepEqual(mails.map((m) => m.to), ["prijava@example.com"]);
      assert.match(mails[0].html, /odjava-token/);
      const sent = await reload("Campaign", world.campaign);
      assert.deepEqual([sent.status, sent.sentCount, sent.failedCount], ["sent", 1, 1]);
      await send();
      assert.equal(mails.length, 1);
    });

    it("a double click does not send it twice", async () => {
      await Promise.all([send(), send(), send()]);
      assert.equal(mails.length, 1);
      assert.equal((await reload("Campaign", world.campaign)).status, "sent");
    });

    it("a test goes only to the address typed in and does not use the campaign up", async () => {
      await admin.post(`/admin/newsletter/kampanje/${world.campaign._id}/probni`, { email: "proba@example.com" });
      assert.deepEqual(mails.map((m) => [m.to, m.subject]), [["proba@example.com", "[TEST] Akcija"]]);
      await admin.post(`/admin/newsletter/kampanje/${world.campaign._id}/probni`, { email: "nije mejl" });
      assert.equal(mails.length, 1);
      assert.notEqual((await reload("Campaign", world.campaign)).status, "sent");
    });
  });

  describe("materials", () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
    const upload = async (file, name, title) => {
      const { getCsrfToken } = await import("../../helpers/csrf.js");
      const { token } = await getCsrfToken(admin.agent, "/prijava");
      return admin.agent.post("/admin/materijali").field("CSRFToken", token).field("title", title).field("isActive", "true").attach("file", file, name).redirects(0);
    };

    it("a visitor downloads exactly the file that was uploaded, until it is switched off", async () => {
      assert.equal((await upload(pdf, "ponuda.pdf", "Ponuda 2027")).status, 302);
      const material = await model("Material").findOne({ title: "Ponuda 2027" }).lean();
      const url = `/materijali/${material.slug}`;
      const file = await request(app).get(`${url}/preuzmi`).buffer(true).parse((res, done) => {
        const parts = [];
        res.on("data", (part) => parts.push(part)).on("end", () => done(null, Buffer.concat(parts)));
      });
      assert.equal(file.status, 200);
      assert.ok(file.body.equals(pdf));
      assert.match(file.headers["content-disposition"], /ponuda/);
      assert.equal((await request(app).get(`${url}/pregled`)).status, 404, "samo slike se prikazuju u pregledaču");
      await model("Material").updateOne({ _id: material._id }, { isActive: false });
      for (const page of ["", "/preuzmi", "/pregled"]) assert.equal((await request(app).get(url + page)).status, 404, page);
    });

    it("refuses a program renamed to .pdf and a type that is not on the list", async () => {
      const total = await model("Material").countDocuments();
      for (const [file, name] of [[Buffer.from("MZ program"), "ponuda.pdf"], [Buffer.from("<script>"), "strana.html"]]) assert.equal((await upload(file, name, "Los")).status, 400, name);
      assert.equal(await model("Material").countDocuments(), total);
      assert.equal(fs.readdirSync(process.env.MATERIALS_DIR).filter((f) => !f.startsWith(".")).length <= 1, true);
    });

    it("a missing file on disk is a 404, not a crash", async () => {
      assert.equal((await request(app).get("/materijali/uputstvo/preuzmi")).status, 404);
    });
  });

  describe("accounts, coupons, time off, tokens", () => {
    it("a coupon spent on a cancelled deal can be given back to the customer", async () => {
      await model("Coupon").updateOne({ _id: world.coupon._id }, { usedCount: 1, usageHistory: [{ user: world.customer._id, order: world.order._id, discountAmount: 200 }] });
      const release = () => admin.post(`/admin/kuponi/${world.coupon._id}/oslobodi`, { type: "order", refId: String(world.order._id), note: "Dogovor" });
      await release();
      await release();
      const coupon = await reload("Coupon", world.coupon);
      assert.deepEqual([coupon.usedCount, coupon.usageHistory.length, coupon.releaseHistory.length], [0, 0, 1]);
    });

    it("an administrator resets somebody's lost second factor and corrects their data", async () => {
      const url = `/admin/korisnici/${world.customer._id}`;
      await model("User").collection.updateOne({ _id: world.customer._id }, { $set: { "twoFactor.enabled": true } });
      await admin.put(`${url}/2fa-reset`);
      assert.notEqual((await model("User").findById(world.customer._id).select("+twoFactor").lean()).twoFactor?.enabled, true);
      await admin.put(url, { firstName: "Nova", lastName: "Ime", phone: "0649998887" });
      assert.equal((await reload("User", world.customer)).firstName, "Nova");
      await admin.put(url, { firstName: "", lastName: "" });
      assert.equal((await reload("User", world.customer)).firstName, "Nova");
    });

    it("time off closes the calendar for that day, and opens it again when removed", async () => {
      const date = inDays(12).toISOString().slice(0, 10);
      const slots = async () => {
        const page = await request(app).get(`/zakazivanje/${world.service.slug}/termin?servicePackageId=${world.service.packages[0]._id}&date=${date}`);
        assert.equal(page.status, 200);
        return new Set(page.text.match(/startTime=[^"&]+/g) || []).size;
      };
      assert.ok((await slots()) > 0);
      await admin.post("/admin/nedostupnost", { employeeId: String(world.employee._id), dateFrom: date, dateTo: date, allDay: "1", reason: "godisnji" });
      const saved = await model("EmployeeTimeOff").findOne({ employee: world.employee._id, _id: { $ne: world.timeOff._id } }).lean();
      assert.ok(saved, "nedostupnost nije sačuvana");
      assert.equal(await slots(), 0);
      await admin.post(`/admin/nedostupnost/${saved._id}/ukloni`);
      assert.ok((await slots()) > 0);
    });

    it("an API token is shown once, works, and dies when revoked", async () => {
      const role = await model("Role").create({ name: "urednik", permissions: ["access_admin_panel", "manage_blog"] });
      const editor = await createCustomer({ role: role._id });
      const refused = await admin.post("/admin/api-tokeni", { name: "Previše", userId: String(admin.user._id), scopes: ["blog"], days: 30 });
      assert.equal(refused.status, 302, "token na nalogu administratora mora biti odbijen");
      const page = await admin.post("/admin/api-tokeni", { name: "Blog alat", userId: String(editor._id), scopes: ["blog"], days: 30 });
      assert.equal(page.status, 200);
      const secret = page.text.match(/elk_[A-Za-z0-9_-]{20,}/)?.[0];
      assert.ok(secret, "tajna nije prikazana");
      assert.ok(!(await admin.get("/admin/api-tokeni")).text.includes(secret));
      const call = () => request(app).get("/api/v1/admin/posts").set("Authorization", `Bearer ${secret}`);
      assert.equal((await call()).status, 200);
      const record = await model("ApiToken").findOne({ name: "Blog alat" }).select("+tokenHash").lean();
      assert.ok(!JSON.stringify(record).includes(secret));
      await admin.post(`/admin/api-tokeni/${record._id}/opozovi`);
      assert.equal((await call()).status, 401);
    });
  });

  describe("marketing through the API", () => {
    const image = { img: "/images/posts/x.webp", imgDesc: "Opis" };
    const cases = [
      ["posts", "Post", { title: "API clanak", excerpt: "Ukratko", content: [{ type: "paragraph", text: "Tekst" }], coverImage: image, status: "draft" }, { title: "Izmenjen", excerpt: "Ukratko" }, "title"],
      ["coupons", "Coupon", { code: "API15", discountType: "percentage", discountValue: 15 }, { discountType: "percentage", discountValue: 25 }, "discountValue"],
      ["business-partners", "BusinessPartner", { name: "API salon", shortDescription: "Opis", outboundUrl: "https://salon.rs", coverImage: image }, { name: "Drugi salon", shortDescription: "Opis", outboundUrl: "https://salon.rs" }, "name"],
      ["newsletter-campaigns", "Campaign", { title: "API kampanja", subject: "Predmet", content: [{ type: "paragraph", text: "Tekst" }] }, { title: "Druga", subject: "Predmet", content: [{ type: "paragraph", text: "Tekst" }] }, "title"],
    ];
    for (const [resource, name, body, change, field] of cases) {
      it(`${resource}: create, change, delete; bad data is refused`, async () => {
        const api = await admin.api();
        assert.equal((await api.post(`/admin/${resource}`, {})).status, 400);
        const created = await api.post(`/admin/${resource}`, body);
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const id = (await model(name).findOne().sort({ _id: -1 }).lean())._id;
        const updated = await api.put(`/admin/${resource}/${id}`, change);
        assert.equal(updated.status, 200, JSON.stringify(updated.body));
        const saved = await model(name).findById(id).lean();
        assert.equal(saved[field], change[field]);
        if (body.coverImage) assert.equal(saved.coverImage.img, image.img, "slika se izgubila pri izmeni");
        assert.equal((await api.delete(`/admin/${resource}/${id}`)).status, 200);
        assert.equal(await model(name).findById(id), null);
        assert.equal((await api.delete(`/admin/${resource}/${id}`)).status, 404);
      });
    }

    it("a post and a campaign are scheduled in the salon's time, whatever clock the server runs on", async () => {
      const api = await admin.api();
      const day = inDays(10).toISOString().slice(0, 10);
      const expected = (await import("../../../src/utils/date.time.util.js")).zonedInputToUtcDate(`${day}T09:30`).toISOString();
      assert.equal((await api.put(`/admin/posts/${world.post._id}/status`, { status: "scheduled", scheduledFor: `${day}T09:30` })).status, 200);
      assert.equal((await reload("Post", world.post)).scheduledFor.toISOString(), expected);
      const campaign = await api.put(`/admin/newsletter-campaigns/${world.campaign._id}`, { title: "Jesen", subject: "Akcija", content: [{ type: "paragraph", text: "T" }], status: "scheduled", scheduledFor: expected });
      assert.equal(campaign.status, 200, JSON.stringify(campaign.body));
      assert.equal((await reload("Campaign", world.campaign)).scheduledFor.toISOString(), expected);
    });

    it("moderates reviews and messages", async () => {
      const api = await admin.api();
      const review = `/admin/testimonials/${world.testimonial._id}`;
      assert.equal((await api.put(`${review}/reject`, {})).status, 200);
      assert.equal((await reload("Testimonial", world.testimonial)).status, "rejected");
      assert.equal((await api.put(`${review}/approve`, { isFeatured: true })).status, 200);
      const approved = await reload("Testimonial", world.testimonial);
      assert.deepEqual([approved.status, approved.isFeatured], ["approved", true]);
      assert.equal((await api.put(`/admin/contacts/${world.contact._id}/status`, { status: "nepoznat" })).status, 400);
      assert.equal((await api.delete(`/admin/newsletter-subscribers/${world.subscriber._id}`)).status, 200);
    });

    it("uploads one picture or several, and refuses anything else", async () => {
      const picture = await sharp({ create: { width: 30, height: 30, channels: 3, background: "#fff" } }).jpeg().toBuffer();
      const login = await request(app).post("/api/v1/auth/login").send({ email: "admin@example.com", password: "Lozinka1234" });
      const post = (url) => request(app).post(`/api/v1/admin/uploads/${url}`).set("Authorization", `Bearer ${login.body.data.token}`);
      const field = fs.readFileSync("src/routes/api/v1/admin-uploads.routes.js", "utf8") + fs.readFileSync("src/controllers/api/v1/admin-uploads.controller.js", "utf8");
      const single = field.match(/processUploadForApi\("(\w+)"\)/)[1];
      const many = field.match(/processMultipleUploadsForApi\("(\w+)"/)[1];
      const one = await post("posts").attach(single, picture, "a.jpg");
      assert.equal(one.status, 201, JSON.stringify(one.body));
      assert.ok(fs.existsSync(path.join(process.env.UPLOAD_PUBLIC_PATH, one.body.data.img)));
      const several = await post("posts/gallery").attach(many, picture, "a.jpg").attach(many, picture, "b.jpg");
      assert.equal(several.body.data.length, 2, JSON.stringify(several.body));
      assert.equal((await post("posts")).status, 400);
      assert.equal((await post("nepoznato").attach(single, picture, "a.jpg")).status, 400);
      assert.equal((await post("posts").attach(single, Buffer.from("nije slika"), { filename: "a.jpg", contentType: "image/jpeg" })).status, 400);
    });
  });
});

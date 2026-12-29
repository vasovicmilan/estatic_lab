import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { ensureRole } from "../../helpers/session.js";
import { buildProduct, buildProductVariation, id } from "../../helpers/factories.js";
import { encrypt, hashPassword } from "../../../src/utils/crypto.util.js";
import { generateTotpSecret } from "../../../src/utils/totp.util.js";
import userRepo from "../../../src/repositories/user.repository.js";
import productRepo from "../../../src/repositories/product.repository.js";
import serviceRepo from "../../../src/repositories/service.repository.js";
import employeeRepo from "../../../src/repositories/employee.repository.js";
import User from "../../../src/models/user.model.js";
import Order from "../../../src/models/order.model.js";
import TemporaryOrder from "../../../src/models/temporary-order.model.js";
import Appointment from "../../../src/models/appointment.model.js";
import * as temporaryOrderService from "../../../src/services/temporary-order.service.js";
import * as orderService from "../../../src/services/order.service.js";
import * as appointmentService from "../../../src/services/appointment.service.js";
import * as availabilityService from "../../../src/services/availability.service.js";

const ADDRESS = { city: "Beograd", street: "Ulica", number: "1", postalCode: "11000" };
const PHONE = "0601234567";

async function createProduct(slug, stock = 100) {
  const product = await productRepo.createProduct(
    buildProduct({ _id: id(), name: slug, slug, sku: slug, variations: [buildProductVariation({ _id: id(), stock })] })
  );
  return { productId: String(product._id), variantId: String(product.variations[0]._id) };
}

describe("checkout, 2FA and booking-capacity regressions (real MongoDB transactions)", () => {
  let app;
  before(async () => { app = await createTestApp(); });
  after(async () => { await closeTestApp(); });
  afterEach(async () => { await clearTestDatabase(); });

  it("the 2FA challenge token gives no access to any API route", async (t) => {
    const previous = process.env.ADMIN_2FA_REQUIRED;
    process.env.ADMIN_2FA_REQUIRED = "true";
    t.after(() => { if (previous === undefined) delete process.env.ADMIN_2FA_REQUIRED; else process.env.ADMIN_2FA_REQUIRED = previous; });
    const role = await ensureRole("admin");
    const admin = await userRepo.createUser({ email: "admin@example.com", password: await hashPassword("Lozinka1234"), firstName: "Admin", lastName: "Test", role: role._id, status: "active", confirmed: true });
    await userRepo.saveTwoFactor(admin._id, { secretEncrypted: encrypt(generateTotpSecret()), recoveryHashes: [], lastStep: 0 });

    const login = await request(app).post("/api/v1/auth/login").send({ email: "admin@example.com", password: "Lozinka1234" });
    const { challengeToken } = login.body.data;
    assert.ok(challengeToken);
    for (const path of ["/api/v1/admin/users", "/api/v1/cart"]) {
      const res = await request(app).get(path).set("Authorization", `Bearer ${challengeToken}`);
      assert.equal(res.status, 401, path);
    }
  });

  it("parallel multi-product checkouts never store a line twice, even when the transaction is retried", async () => {
    await ensureRole("user");
    const shared = await createProduct("zajednicki");
    const own = await Promise.all(Array.from({ length: 6 }, (_, i) => createProduct(`svoj-${i}`)));
    for (let round = 0; round < 2; round += 1) {
      await Promise.all(own.map((item, i) => temporaryOrderService.createTemporaryOrder({
        items: [{ ...item, quantity: 1 }, { ...shared, quantity: 1 }],
        contact: { email: `kupac${round}-${i}@example.com`, firstName: "Kupac", lastName: "Test" }, phone: PHONE, address: ADDRESS,
      })));
    }
    const orders = await TemporaryOrder.find().lean();
    assert.equal(orders.length, 12);
    assert.deepEqual(orders.map((o) => o.items.length), Array(12).fill(2));
  });

  it("parallel manual orders for new guests always point to a user that exists", async () => {
    await ensureRole("user");
    const item = await createProduct("rucna");
    await Promise.all(Array.from({ length: 6 }, (_, i) => orderService.createManualOrder(
      { items: [{ ...item, quantity: 1 }], contact: { email: `gost${i}@example.com`, firstName: "Gost", lastName: "Test" }, phone: PHONE, address: ADDRESS },
      { actorId: "admin", actorRole: "admin" }
    )));
    const orders = await Order.find().lean();
    assert.equal(orders.length, 6);
    for (const order of orders) assert.ok(await User.exists({ _id: order.user }), "order.user must exist");
  });

  describe("web checkout form", () => {
    async function checkout(extra) {
      await ensureRole("user");
      const item = await createProduct("web");
      const agent = request.agent(app);
      const { token } = (await agent.get("/csrf-token")).body;
      await agent.post("/korpa/dodaj").set("x-csrf-token", token).type("form").send({ ...item, quantity: 1 });
      return agent.post("/korpa/naplata").set("x-csrf-token", token).type("form")
        .send({ firstName: "Milica", email: "milica@example.com", phone: PHONE, ...ADDRESS, ...extra });
    }

    it("accepts a guest without a last name (the field is optional)", async () => {
      const res = await checkout({});
      assert.equal(res.status, 302);
      assert.equal(await TemporaryOrder.countDocuments(), 1);
    });

    it("refuses a phone without digits on the form, reserves no stock and keeps what was typed", async () => {
      const res = await checkout({ phone: "abcdefgh" });
      assert.equal(res.status, 400);
      assert.match(res.text, /Neispravan broj telefona/);
      assert.match(res.text, /abcdefgh/);
      assert.equal(await TemporaryOrder.countDocuments(), 0);
      assert.equal((await productRepo.findProductBySlug("web")).variations[0].stock, 100);
    });

    it("rejects a filled honeypot and reserves no stock", async () => {
      const res = await checkout({ lastName: "Bot", nickname: "bot" });
      assert.equal(res.status, 400);
      assert.equal(await TemporaryOrder.countDocuments(), 0);
    });
  });

  describe("unassigned appointments hold a seat", () => {
    const WORKING_HOURS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({ day, slots: [{ from: "08:00", to: "20:00" }] }));
    const at = (hour) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 3); d.setUTCHours(hour, 0, 0, 0); return d; };

    async function createService(slug) {
      return serviceRepo.createService({ name: slug, slug, image: { img: "/x.webp", imgDesc: "x" }, packages: [{ name: "60", slug: "60", duration: 60, totalPrice: 3000, isActive: true }], isActive: true });
    }
    async function createEmployee(name, services) {
      const role = await ensureRole("employee");
      const user = await userRepo.createUser({ email: `${name}@example.com`, firstName: "Terapeut", lastName: name, role: role._id });
      return employeeRepo.createEmployee({ userId: user._id, services: services.map((s) => s._id), isActive: true, workingHours: WORKING_HOURS });
    }
    let counter = 0;
    const book = (service, startTime, extra = {}) => appointmentService.bookAppointment({
      serviceId: String(service._id), servicePackageId: String(service.packages[0]._id), startTime,
      contact: { email: `klijent${(counter += 1)}@example.com`, firstName: "Klijent", phone: PHONE }, ...extra,
    });
    const settle = async (promises) => (await Promise.allSettled(promises)).filter((r) => r.status === "fulfilled").length;

    it("accepts only as many simultaneous bookings as there are therapists", async () => {
      await ensureRole("user");
      const service = await createService("masaza");
      await createEmployee("prvi", [service]); await createEmployee("drugi", [service]);
      assert.equal(await settle(Array.from({ length: 5 }, () => book(service, at(10)))), 2);
      assert.equal(await Appointment.countDocuments({ status: "pending" }), 2);

      const slots = await availabilityService.getAvailableSlots({ serviceId: String(service._id), servicePackageId: String(service.packages[0]._id), date: at(10) });
      const starts = slots.map((s) => s.startTime.getTime());
      assert.equal(starts.includes(at(10).getTime()), false, "the full slot is no longer offered");
      assert.ok(starts.includes(at(14).getTime()), "a free slot still is");
    });

    it("counts therapists shared between services", async () => {
      await ensureRole("user");
      const massage = await createService("masaza"); const facial = await createService("lice");
      const both = await createEmployee("oba", [massage, facial]); await createEmployee("samo-masaza", [massage]);
      await book(massage, at(10)); // unassigned: either of them can take it
      await book(facial, at(10)); // only "oba" can, "samo-masaza" is left for the massage
      const assigned = await Appointment.findOne({ service: facial._id }).lean();
      assert.equal(String(assigned.employee), String(both._id));
      await assert.rejects(() => book(massage, at(10)), (e) => e.statusCode === 400);
    });

    it("refuses an explicitly chosen therapist who is needed for unassigned appointments", async () => {
      await ensureRole("user");
      const service = await createService("masaza");
      const first = await createEmployee("prvi", [service]); await createEmployee("drugi", [service]); await createEmployee("treci", [service]);
      await book(service, at(10)); await book(service, at(10));
      const chosen = { employeeId: String(first._id) };
      await book(service, at(10), chosen); // third therapist, third booking
      assert.equal(await Appointment.countDocuments(), 3);
      await Appointment.deleteMany({ employee: first._id });
      await Appointment.updateMany({}, { $set: { employee: null, assignedTo: null } });
      await Appointment.create({ ...(await Appointment.findOne().lean()), _id: id() });
      await assert.rejects(() => book(service, at(10), chosen), (e) => e.statusCode === 400);
    });

    it("rescheduling and reopening respect the held seats; the admin can still assign", async () => {
      await ensureRole("user");
      const service = await createService("masaza");
      const first = await createEmployee("prvi", [service]); await createEmployee("drugi", [service]);
      const { appointment: a } = await book(service, at(10)); await book(service, at(10));
      const { appointment: moved } = await book(service, at(14));
      await assert.rejects(() => appointmentService.rescheduleAppointment(String(moved.id), at(10), "admin", "admin"), (e) => e.statusCode === 400);
      await appointmentService.rescheduleAppointment(String(moved.id), at(16), "admin", "admin");

      await appointmentService.cancelAppointment(String(a.id), "x", "admin", "admin");
      await book(service, at(10));
      await assert.rejects(() => appointmentService.reopenAppointment(String(a.id), "admin", "admin"), (e) => e.statusCode === 400);

      const waiting = await Appointment.findOne({ status: "pending", employee: null, startTime: at(10) }).lean();
      await appointmentService.reassignAppointment(String(waiting._id), String(first._id), "admin");
      assert.equal(String((await Appointment.findById(waiting._id).lean()).employee), String(first._id));
    });
  });
});

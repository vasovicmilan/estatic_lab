// One valid document of every kind, linked the way real data is linked. Used by the route-matrix
// tests, which need an existing id for every ":param" in the application.
import mongoose from "mongoose";
import { buildPhoneRecord } from "../../src/utils/phone.util.js";
import { buildAddressRecord } from "../../src/utils/address.util.js";
import { ensureRole } from "./session.js";

const model = (name) => mongoose.model(name);
const image = (dir) => ({ img: `/images/${dir}/x.webp`, imgDesc: "Opis slike" });
const HOUR = 60 * 60 * 1000;

export const ALL_WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({
  day,
  slots: [{ from: "00:00", to: "23:59" }],
}));

export function inDays(days, hour = 10) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date;
}

export async function createCustomer(overrides = {}) {
  const role = await ensureRole("user");
  return model("User").create({
    email: `kupac-${new mongoose.Types.ObjectId()}@example.com`,
    firstName: "Jovana",
    lastName: "Jovic",
    phone: buildPhoneRecord("0641112223"),
    role: role._id,
    status: "active",
    confirmed: true,
    ...overrides,
  });
}

export async function createEmployee({ user, services = [], ...overrides } = {}) {
  const role = await ensureRole("employee");
  const employeeUser = user || (await createCustomer({ firstName: "Ana", lastName: "Anic", role: role._id }));
  return model("Employee").create({ userId: employeeUser._id, services, workingHours: ALL_WEEK, isActive: true, payType: "commission", commissionRate: 20, ...overrides });
}

export async function createPartner({ user, ...overrides } = {}) {
  const role = await ensureRole("partner");
  const partnerUser = user || (await createCustomer({ firstName: "Petar", lastName: "Peric", role: role._id }));
  return model("Partner").create({ userId: partnerUser._id, commissionRateServices: 10, commissionRateProducts: 5, ...overrides });
}

export async function createService(overrides = {}) {
  const key = new mongoose.Types.ObjectId().toString();
  return model("Service").create({
    name: "Relaks Masaza",
    slug: `masaza-${key}`,
    shortDescription: "Kratak opis",
    image: image("services"),
    packages: [{ name: "60 minuta", slug: "60-minuta", duration: 60, totalPrice: 3000, isActive: true }],
    isActive: true,
    ...overrides,
  });
}

export async function createProduct({ stock = 10, price = 2000, ...overrides } = {}) {
  const key = new mongoose.Types.ObjectId().toString();
  return model("Product").create({
    name: "Krema Za Lice",
    sku: `SKU-${key}`,
    slug: `krema-${key}`,
    shortDescription: "Kratak opis",
    image: image("products"),
    variations: [{ label: "50ml", price, stock, isActive: true }],
    isActive: true,
    ...overrides,
  });
}

export function orderFields(user, product, { quantity = 1, ...overrides } = {}) {
  const variation = product.variations[0];
  const subtotal = variation.price * quantity;
  return {
    user: user._id,
    contactSnapshot: { firstName: user.firstName, lastName: user.lastName, email: user.email },
    phone: buildPhoneRecord("0641112223"),
    address: buildAddressRecord({ city: "Novi Sad", postalCode: "21000", street: "Glavna", number: "1" }),
    items: [{ product: product._id, variant: variation._id, title: product.name, variantLabel: variation.label, price: variation.price, quantity }],
    subtotal,
    ...overrides,
  };
}

export async function createOrder(user, product, overrides = {}) {
  return model("Order").create(orderFields(user, product, overrides));
}

export async function createTemporaryOrder(user, product, overrides = {}) {
  return model("TemporaryOrder").create({
    ...orderFields(user, product, overrides),
    verificationToken: new mongoose.Types.ObjectId().toString(),
    tokenExpiration: new Date(Date.now() + 24 * HOUR),
    ...overrides,
  });
}

export async function createAppointment({ user, service, employee = null, startTime = inDays(3), ...overrides }) {
  const variant = service.packages[0];
  return model("Appointment").create({
    user: user._id,
    service: service._id,
    variant: { servicePackageId: variant._id, name: variant.name, duration: variant.duration, price: variant.totalPrice },
    employee: employee?._id || null,
    assignedTo: employee?._id || null,
    startTime,
    endTime: new Date(startTime.getTime() + variant.duration * 60000),
    status: "pending",
    contactSnapshot: { firstName: user.firstName, lastName: user.lastName, email: user.email, phone: buildPhoneRecord("0641112223") },
    ...overrides,
  });
}

export async function createPackage(service, overrides = {}) {
  return model("Package").create({
    name: "Dan Za Sebe",
    slug: `dan-${new mongoose.Types.ObjectId()}`,
    description: "Opis paketa",
    items: [{ service: service._id, servicePackageId: service.packages[0]._id, sessions: 3 }],
    totalPrice: 8000,
    image: image("packages"),
    isActive: true,
    ...overrides,
  });
}

export async function createPackagePurchase({ user, pkg, service, admin, ...overrides }) {
  return model("PackagePurchase").create({
    user: user._id,
    userSnapshot: { firstName: user.firstName, lastName: user.lastName },
    package: pkg._id,
    items: [{ service: service._id, servicePackageId: service.packages[0]._id, sessionsTotal: 3, unitPrice: 2666 }],
    originalPrice: 8000,
    pricePaid: 8000,
    purchasedBy: admin._id,
    ...overrides,
  });
}

/** Everything the public site, the portals and the admin panel can show, one of each. */
export async function seedWorld({ admin, club = false } = {}) {
  const customer = await createCustomer();
  const owner = admin || customer;
  const [serviceCategory, productCategory, postCategory, tag] = await Promise.all([
    model("Category").create({ name: "Masaze", slug: "masaze", domain: "service", shortDescription: "Opis" }),
    model("Category").create({ name: "Kreme", slug: "kreme", domain: "product", shortDescription: "Opis" }),
    model("Category").create({ name: "Saveti", slug: "saveti", domain: "post", shortDescription: "Opis" }),
    model("Tag").create({ name: "Opustanje", slug: "opustanje", domain: "service" }),
  ]);
  const service = await createService({ categories: [serviceCategory._id], tags: [tag._id] });
  const product = await createProduct({ categories: [productCategory._id] });
  const pkg = await createPackage(service);
  const employee = await createEmployee({ services: [service._id] });
  const partner = await createPartner();
  const appointment = await createAppointment({ user: customer, service, employee });
  const order = await createOrder(customer, product);
  const temporaryOrder = await createTemporaryOrder(customer, product);
  const packagePurchase = await createPackagePurchase({ user: customer, pkg, service, admin: owner });
  const payoutRequest = await model("PayoutRequest").create({ earnerType: "partner", partner: partner._id, amount: 500 });
  await model("CommissionEntry").create([
    { earnerType: "partner", partner: partner._id, sourceType: "order", order: order._id, baseValue: 2000, rate: 5, amount: 900, status: "earned" },
    { earnerType: "employee", employee: employee._id, sourceType: "appointment", appointment: appointment._id, baseValue: 3000, rate: 20, amount: 600, status: "earned" },
  ]);
  const coupon = await model("Coupon").create({ code: "LETO10", discountType: "percentage", discountValue: 10, partner: partner._id });
  const voucherCoupon = await model("Coupon").create({ code: "POKLON1", discountType: "fixed", discountValue: 3000, origin: "voucher", hasBalance: true });
  const voucher = await model("Voucher").create({
    coupon: voucherCoupon._id, code: "POKLON1", kind: "amount", amount: 3000, label: "Vaučer 3000", recipientEmail: "primalac@example.com", amountPaid: 3000, validUntil: inDays(90),
  });
  const expert = await model("Expert").create({
    firstName: "Mina", lastName: "Minic", title: "Kozmeticar", slug: "mina-minic", shortBio: "Kratko", bio: "Duze", image: image("experts"), services: [service._id], isActive: true,
  });
  const resource = await model("Resource").create({ name: "Soba 1", capacity: 1 });
  const post = await model("Post").create({
    title: "Kako se opustiti", slug: "kako-se-opustiti", excerpt: "Kratak opis", content: [{ type: "paragraph", text: "Tekst", order: 0 }],
    coverImage: image("posts"), author: owner._id, status: "published", publishedAt: new Date(Date.now() - HOUR), categories: [postCategory._id],
  });
  const contact = await model("Contact").create({ firstName: "Iva", lastName: "Ivic", email: "iva@example.com", topic: "Pitanje", message: "Zanima me vise", consent: true });
  const subscriber = await model("NewsLetter").create({ email: "prijava@example.com", unsubscribeToken: "odjava-token" });
  const testimonial = await model("Testimonial").create({
    name: "Milica", email: "milica@example.com", service: service._id, rating: 5, message: "Odlicno iskustvo", consentGiven: true, status: "approved",
  });
  const campaign = await model("Campaign").create({ title: "Akcija", subject: "Akcija", content: [{ type: "paragraph", text: "Tekst", order: 0 }] });
  const businessPartner = await model("BusinessPartner").create({
    name: "Uniforme", slug: "uniforme", shortDescription: "Radna odeca", coverImage: image("partners"), outboundUrl: "https://primer.rs", isActive: true,
  });
  const material = await model("Material").create({
    title: "Uputstvo", slug: "uputstvo", file: { storedName: "nema.pdf", originalName: "uputstvo.pdf", mimeType: "application/pdf", size: 10 },
  });
  const employeeCard = await model("EmployeeCard").create({ employee: employee._id, slug: "anaanic1", isPublic: true, displayName: "Ana Anic" });
  const wheel = await model("Wheel").create({ name: "Tocak", slug: "tocak-leto", isActive: true });
  const prize = await model("WheelPrize").create({
    wheel: wheel._id, key: "popust", label: "Popust 10%", shortLabel: "10%", weight: 1, discountType: "percentage", discountValue: 10, isFallback: true, includeProducts: true,
  });
  const lead = await model("Lead").create({
    firstName: "Lea", lastName: "Lic", wheel: wheel._id, email: "lea@example.com", phone: buildPhoneRecord("0649998887"), segment: "usluge",
    consentContact: true, prize: prize._id, prizeLabel: prize.label, coupon: coupon._id, couponCode: coupon.code, couponValidUntil: inDays(30),
  });
  const apiToken = await model("ApiToken").create({ name: "Test", user: owner._id, tokenHash: "hash", prefix: "elt_x", scopes: [], expiresAt: inDays(30), createdBy: owner._id });
  const timeOff = await model("EmployeeTimeOff").create({ employee: employee._id, startTime: inDays(20), endTime: inDays(21) });
  await model("LogSummary").create({ date: "2026-01-05" });
  await model("BusinessReportSummary").create({ periodType: "daily", periodKey: "2026-01-05", periodStart: new Date("2026-01-05"), periodEnd: new Date("2026-01-06") });

  const world = {
    customer, serviceCategory, productCategory, postCategory, tag, service, product, pkg, employee, partner, appointment, order, temporaryOrder, packagePurchase,
    payoutRequest, coupon, voucher, expert, resource, post, contact, subscriber, testimonial, campaign, businessPartner, material, employeeCard, wheel, prize, lead, apiToken, timeOff,
    role: await ensureRole("user"),
  };
  return club ? { ...world, ...(await seedClub({ customer, owner })) } : world;
}

export async function seedClub({ customer, owner }) {
  const card = await model("ClubCard").create({ user: customer._id, number: "EL-0001" });
  const plan = await model("ClubPlan").create({ name: "Mesecna", price: 5000, visits: 8, validDays: 30 });
  const payment = await model("ClubPayment").create({
    card: card._id, plan: plan._id, planName: plan.name, visitsTotal: 8, amountPaid: 5000, expiresAt: inDays(30), recordedBy: owner._id,
  });
  const event = await model("ClubEvent").create({ name: "Joga", slug: "joga", durationMinutes: 60, capacity: 10 });
  const session = await model("ClubSession").create({ event: event._id, startsAt: inDays(2), endsAt: inDays(2, 11), capacity: 10 });
  const registration = await model("ClubRegistration").create({
    session: session._id, card: card._id, user: customer._id, firstName: "Jovana", lastName: "Jovic", email: customer.email, cancelToken: "klub-odjava",
  });
  return { card, plan, payment, event, session, registration };
}

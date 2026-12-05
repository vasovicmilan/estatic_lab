import { Schema, model } from "mongoose";

// one row per use that was GIVEN BACK (appointment/order cancelled, package cancelled before any
// session was used, or an admin released it by hand). The use itself is removed from usageHistory
// so limits no longer count it - this log keeps the trail of what was released, when and why.
const CouponReleaseSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", default: null },
    appointment: { type: Schema.Types.ObjectId, ref: "Appointment", default: null },
    packagePurchase: { type: Schema.Types.ObjectId, ref: "PackagePurchase", default: null },
    order: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    discountAmount: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: Date.now },
    reason: { type: String, enum: ["auto", "manual"], default: "auto" },
    releasedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    note: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const CouponUsageSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // exactly one of these three is set per redemption - a coupon discounts a
    // single booking, a package purchase, or an order, never more than one, but the
    // same Coupon document/discount logic covers any of them
    appointment: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      default: null,
    },
    packagePurchase: {
      type: Schema.Types.ObjectId,
      ref: "PackagePurchase",
      default: null,
    },
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    discountAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    usedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const ProductDiscountSchema = new Schema(
  {
    discountType: { type: String, enum: ["percentage", "fixed"], required: true },
    discountValue: { type: Number, required: true, min: 0 },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    minOrderValue: { type: Number, default: 0, min: 0 },
    // prazno = važi za sve artikle, isto pravilo kao applicableServices/
    // applicablePackages iznad - ali samo OTKAD je admin uopšte uključio ovaj
    // blok (postojanje productDiscount objekta je taj "uključен" signal).
    applicableProducts: [{ type: Schema.Types.ObjectId, ref: "Product" }],
    // Suprotno od applicableProducts iznad: umesto ručnog nabrajanja pojedinačnih
    // artikala (belo listanje), ovo isključuje CELU kategoriju (i sve njene
    // podkategorije - videti category.service.js's getCategoryAndDescendantIds,
    // isti obrazac koji se koristi svuda gde hijerarhija kategorija ima značaj)
    // iz ovog kupona - i svaki BUDUĆI artikal dodat u tu kategoriju je automatski
    // pokriven bez ikakve naknadne izmene kupona. Namenjeno stavkama koje su
    // "priča za sebe" i ne bi trebalo da idu preko opšteg partnerskog popusta
    // (npr. skupi/veliki aparati koji se prodaju uz pojedinačan dogovor) - za
    // razliku od applicableProducts, koje bi za isti cilj zahtevalo ručno
    // ažuriranje svakog kupona svaki put kad se doda novi skup artikal.
    // Isključenje UVEK pobeđuje, čak i nad eksplicitnim pogotkom na
    // applicableProducts iznad - videti coupon.service.js's
    // resolveProductCouponEligibility za tačnu logiku provere.
    excludedCategories: [{ type: Schema.Types.ObjectId, ref: "Category" }],
  },
  { _id: false }
);

const CouponSchema = new Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },

    // ---- usluge/paketi (glavni, uvek aktivan deo kupona) ----
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      min: 0,
    },
    // gornja granica popusta kad je discountType "percentage" - bez efekta kod
    // "fixed" jer je iznos već fiksan. null = bez ograničenja. Sprečava scenario
    // gde procenat koji je razuman za uobičajenu uslugu/paket ispadne apsurdno
    // visok u RSD kad se primeni na neočekivano skupu stavku.
    maxDiscountAmount: {
      type: Number,
      default: null,
      min: 0,
    },

    // preimenovano iz minAppointmentValue - polje se odnosi na usluge I pakete,
    // ne samo na termine, ime je sad tačnije. Odvojeno od productDiscount.minOrderValue
    // ispod, koje važi isključivo za artikal-deo kupona.
    minValue: {
      type: Number,
      default: 0,
      min: 0,
    },

    maxUses: {
      type: Number,
      default: null,
    },
    maxUsesPerUser: {
      type: Number,
      default: 1,
    },
    usedCount: {
      type: Number,
      default: 0,
    },

    usageHistory: {
      type: [CouponUsageSchema],
      default: [],
    },

    releaseHistory: {
      type: [CouponReleaseSchema],
      default: [],
    },

    applicableServices: [{ type: Schema.Types.ObjectId, ref: "Service" }],
    applicablePackages: [{ type: Schema.Types.ObjectId, ref: "Package" }],

    // ---- artikli (opciono, isključeno po defaultu) ----
    // null = kupon uopšte NE važi za porudžbine artikala - namerno restriktivan
    // default, za razliku od usluga/paketa gde prazna applicableServices/
    // applicablePackages znači "važi za sve". Razlog: partnerski referalni kod
    // sa širokim dosegom (npr. 15%) ne sme automatski da se primeni i na skupe
    // aparate samo zato što niko nije eksplicitno isključio tu mogućnost - videti
    // productDiscount.discountType/discountValue, koji su namerno nezavisni od
    // gornjeg discountType/discountValue (usluge mogu biti na procentu, artikli
    // na fiksnom iznosu, ili obrnuto).
    productDiscount: {
      type: ProductDiscountSchema,
      default: null,
    },

    // when set, this coupon is a partner's affiliate/referral code - redeeming it
    // still discounts the customer normally, but also queues a commission entry
    // for this partner once the underlying appointment/order actually completes
    // (see commission.service.js)
    partner: {
      type: Schema.Types.ObjectId,
      ref: "Partner",
      default: null,
      index: true,
    },

    // when set, this is an employee's personal code: their business card (vizitka) links carry
    // it as ?code=, so a customer arriving from the card gets the discount applied automatically.
    // The employee field itself creates no commission. The referral cut for a customer brought through
    // the card goes through the partner program: the coupon also carries `partner` (the employee's own
    // partner profile), and commission.service.js pays that partner as for any referral coupon. The
    // employee's commission for the work itself is a separate entry, so the two never collide.
    employee: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
      index: true,
    },

    validFrom: {
      type: Date,
      default: Date.now,
    },
    // null means "never expires" - the actual expiration check (coupon.service.js's
    // validateCoupon) already treats a missing validUntil this way; this was the
    // only place still forcing an end date to be required
    validUntil: {
      type: Date,
      default: null,
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },

    // Who made this coupon. "wheel" coupons (one single-use code per prize won, minted by
    // wheel.service.js) are hundreds of near-identical rows - they live in their own admin view
    // (/admin/tocak/kuponi) and are left out of the main coupon list. Documents created before
    // this field existed have no `origin` at all and count as "manual".
    origin: {
      type: String,
      enum: ["manual", "wheel", "voucher"],
      default: "manual",
      index: true,
    },
    wheelPrizeKey: {
      type: String,
      default: null,
      index: true,
    },

    // "voucher" coupons (see voucher.model.js) are paid for up front, so the whole value is a balance:
    // hasBalance = the coupon is a pot of money (discountValue, fixed) that can be spent over SEVERAL
    // bookings. Each use takes min(remaining, price); what is left stays for the next one. The
    // remaining amount is never stored - it is discountValue minus the sum of usageHistory
    // discountAmounts, so releasing a use (cancelled appointment) gives the money back by itself.
    // Such a coupon has maxUses / maxUsesPerUser = null; only the balance and the expiry limit it.
    hasBalance: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

CouponSchema.index({ isActive: 1, validUntil: 1 });
CouponSchema.index({ "usageHistory.user": 1 });
CouponSchema.index({ "usageHistory.appointment": 1 });
CouponSchema.index({ "usageHistory.packagePurchase": 1 });
CouponSchema.index({ "usageHistory.order": 1 });
CouponSchema.index({ "productDiscount.applicableProducts": 1 });
CouponSchema.index({ "productDiscount.excludedCategories": 1 });

export default model("Coupon", CouponSchema);
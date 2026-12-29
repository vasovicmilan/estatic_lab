import { FEATURES } from "../../../config/features.config.js";
import { imagePreviewUrl } from "../../../utils/html.util.js";
import { DAYS_OF_WEEK } from "../../../utils/working-hours.util.js";

const DAY_LABELS = {
  monday: "Ponedeljak",
  tuesday: "Utorak",
  wednesday: "Sreda",
  thursday: "Četvrtak",
  friday: "Petak",
  saturday: "Subota",
  sunday: "Nedelja",
};

function translateDay(day) {
  return DAY_LABELS[day] || day;
}

// Unconfigured default shown when the singleton document somehow has no
// workingHours yet (shouldn't happen in practice - site-settings.model.js's
// schema always supplies defaultWorkingHours() - but mirrors it here anyway
// so this presenter never crashes indexing into an empty array) - same
// "every day isOpen:false" shape as the model default.
function defaultWorkingHoursValue() {
  return DAYS_OF_WEEK.map((day) => ({ day, isOpen: false, from: "09:00", to: "20:00" }));
}

// site-settings.service.js's getSiteSettingsForEdit hands back `date` as a
// real Date instance (straight off the Mongoose subdocument, not a
// pre-serialized string) - String(aDateInstance) gives its verbose
// toString() form ("Wed Jan 01 2026 00:00:00 GMT+0000 (...)"), not an ISO
// string, so slicing THAT to 10 chars would silently produce garbage
// ("Wed Jan 0") instead of "2026-01-01". Handles a plain string too (in case
// this is ever called with an already-serialized value, e.g. re-rendering
// req.body after a validation error) for the same reason coupon.presenter.js
// guards its own date fields with `String(...).slice(0, 10)`.
function toDateInputValue(date) {
  if (!date) return "";
  if (date instanceof Date) return isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
  return String(date).slice(0, 10);
}

export function prepareSiteSettingsFormData(settings) {
  const values = settings || {};
  const hero = values.hero || {};
  const policy = values.bookingPolicy || {};
  const currency = values.currency || {};
  const commissionPolicy = values.commissionPolicy || {};
  const business = values.business || {};
  const shopPolicy = values.shopPolicy || {};

  const fields = [
    {
      sectionTitle: "Naslovna slika",
      name: "heroImage",
      label: "Hero slika (naslovna slika početne strane)",
      type: "file",
      accept: "image/*",
      required: false,
      width: 6,
      preview: imagePreviewUrl(hero.image),
      help: "Preporučena širina: 1600px. Ako se ne izabere nova slika, zadržava se postojeća.",
    },
    {
      name: "heroImageAlt",
      label: "Opis slike (alt tekst)",
      type: "text",
      width: 6,
      required: false,
      value: hero.imageAlt || "",
    },

    // ---- Politika zakazivanja ----
    // Was hardcoded in config/booking.config.js - see runtime-settings.cache.js
    // for why this is safe to edit live (no restart needed, takes effect on
    // the next request via site-settings.controller.js's refresh).
    {
      sectionTitle: "Politika zakazivanja",
      name: "bufferMinutes",
      label: "Razmak između termina (minuti)",
      type: "number",
      width: 6,
      required: true,
      value: policy.bufferMinutes,
      help: "Vreme rezervisano pre i posle svakog termina za pripremu/čišćenje.",
    },
    {
      name: "slotGridMinutes",
      label: "Korak ponuđenih termina",
      type: "select",
      width: 6,
      required: true,
      value: String(policy.slotGridMinutes),
      // string values: _form.ejs compares the posted (string) value to option.value with ===
      // current value is always kept in the list, so a previously saved custom step never silently changes
      options: [...new Set([15, 30, 45, 60, policy.slotGridMinutes].filter(Boolean))]
        .sort((a, b) => a - b)
        .map((m) => ({ value: String(m), label: m === 60 ? "1 sat (09:00, 10:00...)" : `${m} minuta` })),
      help: "Na kojim razmacima se nude termini, npr. 30 min → 09:00, 09:30, 10:00...",
    },
    {
      name: "userCancellationCutoffHours",
      label: "Rok za samostalno otkazivanje (sati)",
      type: "number",
      width: 6,
      required: true,
      value: policy.userCancellationCutoffHours,
      help: "Koliko sati unapred klijent sme sam da otkaže termin.",
    },
    {
      name: "bookingMinLeadMinutes",
      label: "Minimalna najava za novo zakazivanje (minuti)",
      type: "number",
      width: 6,
      required: true,
      value: policy.bookingMinLeadMinutes ?? 60,
      help: "Npr. 60 → u 11:51 prvi ponuđeni termin je najranije 12:51 (a zbog mreže termina, 13:00).",
    },
    {
      name: "rescheduleMinLeadMinutes",
      label: "Minimalna najava za novo vreme (minuti)",
      type: "number",
      width: 6,
      required: true,
      value: policy.rescheduleMinLeadMinutes,
    },
    {
      name: "rescheduleSameDayFloorHours",
      label: "Prag za pomeranje - samo isti dan (sati)",
      type: "number",
      width: 6,
      required: true,
      value: policy.rescheduleSameDayFloorHours,
      help: "Ispod ovog broja sati, termin se uopšte ne može pomeriti (osim od strane admina).",
    },
    {
      name: "rescheduleCutoffHours",
      label: "Prag za slobodno pomeranje (sati)",
      type: "number",
      width: 6,
      required: true,
      value: policy.rescheduleCutoffHours,
      help: "Iznad ovog broja sati, termin se može pomeriti na bilo koji dan/vreme.",
    },

    // ---- Provizija ----
    // See commission.service.js's own comment on recordAppointmentCommissions
    // for exactly where this applies: a package-covered appointment's employee
    // commission, AND a manually-created appointment (walk-in gift, nagrada,
    // poklon) with an admin-set price override - guaranteeing at least this
    // much even when the package/price was sniženo/promotivno or given away
    // entirely (0 RSD), AND an appointment booked with a coupon (the discount
    // lowers the charged price, not the work). An ordinary a-la-carte
    // appointment at the full catalog price is never affected by this setting.
    {
      sectionTitle: "Provizija",
      name: "minimumSessionCommission",
      label: "Minimalna provizija po dolasku - paket, kupon ili ručno kreiran termin (RSD)",
      type: "number",
      width: 6,
      required: true,
      min: 0,
      value: commissionPolicy.minimumSessionCommission,
      help: "Garantovan minimum za zaposlenog na proviziji kada je termin plaćen iz paketa prodatog po sniženoj/promotivnoj ceni ili poklonjenog (0 RSD), ili kada je termin zakazan sa kuponom, ili ručno kreiran sa ručno podešenom cenom (poklon, nagrada i slično) - podrazumevano 500 RSD; štiti od toga da niska/nulta cena obračuna proviziju na skoro ništa.",
    },


    // ---- Podaci o firmi ----
    // Footer, kontakt, e-mailovi, SEO (JSON-LD) i llms.txt - važe odmah po čuvanju (bez restarta).
    // Ako se ništa nije menjalo, prikazane su vrednosti iz koda/env-a (business.config.js).
    {
      sectionTitle: "Podaci o firmi",
      name: "businessName",
      label: "Naziv sajta / salona",
      type: "text",
      width: 6,
      required: true,
      value: business.name || "",
      help: "Prikazuje se u e-mailovima, naslovima i strukturiranim podacima.",
    },
    { name: "businessLegalName", label: "Pravni naziv firme", type: "text", width: 6, required: true, value: business.legalName || "" },
    { name: "businessAlternateName", label: "Alternativni naziv (opciono)", type: "text", width: 6, required: false, value: business.alternateName || "", help: "Npr. drugi naziv pod kojim vas klijenti traže." },
    { name: "businessEmail", label: "Kontakt email", type: "email", width: 6, required: true, value: business.email || "", help: "Javni email (footer, kontakt) i adresa za podršku u e-mailovima." },
    { name: "businessAdminEmail", label: "Email za obaveštenja administratoru", type: "email", width: 6, required: false, value: business.adminEmail || "", help: "Na ovu adresu stižu obaveštenja o terminima, porudžbinama i porukama. Prazno = kontakt email." },
    { name: "businessPhone", label: "Telefon", type: "tel", width: 6, required: true, value: business.phone || "", help: "Salon i usluge, npr. +381 65 977 4001. Link za pozivanje se pravi automatski." },
    { name: "businessB2bPhone", label: "Telefon za aparate i saradnju (B2B)", type: "tel", width: 6, required: false, value: business.b2bPhone || "", help: "Npr. +381 65 977 4000. Prazno = ne prikazuje se." },
    { name: "businessB2bInstagram", label: "Instagram za aparate i saradnju (B2B)", type: "url", width: 6, required: false, value: business.b2bInstagram || "", help: "Isti link mora biti i u spisku društvenih mreža. Ostali Instagram nalozi se prikazuju kao nalozi salona." },
    { name: "businessTaxId", label: "PIB", type: "text", width: 3, required: false, value: business.taxId || "", help: "9 cifara. Prazno ako nije registrovano." },
    { name: "businessRegistrationNumber", label: "Matični broj", type: "text", width: 3, required: false, value: business.registrationNumber || "", help: "8 cifara." },
    { name: "businessStreetAddress", label: "Ulica i broj", type: "text", width: 6, required: true, value: business.streetAddress || "" },
    { name: "businessAddressLocality", label: "Grad", type: "text", width: 3, required: true, value: business.addressLocality || "" },
    { name: "businessPostalCode", label: "Poštanski broj", type: "text", width: 3, required: false, value: business.postalCode || "" },
    { name: "businessAddressCountry", label: "Država (kod)", type: "text", width: 3, required: true, value: business.addressCountry || "RS", help: "Dvoslovni kod, npr. RS." },
    { name: "businessLatitude", label: "Geografska širina", type: "number", width: 3, required: false, step: "any", value: business.latitude ?? "" },
    { name: "businessLongitude", label: "Geografska dužina", type: "number", width: 3, required: false, step: "any", value: business.longitude ?? "" },
    {
      name: "businessSameAs",
      label: "Društvene mreže (jedan link po redu)",
      type: "textarea",
      width: 12,
      rows: 4,
      required: false,
      value: (business.sameAs || []).join("\n"),
      help: "Instagram, Facebook, YouTube, TikTok... Linkovi moraju počinjati sa https://.",
    },

    // ---- Dostava i provizije ----
    {
      sectionTitle: "Dostava i provizije",
      name: "defaultShippingPrice",
      label: "Cena dostave (fiksna, standardna pošiljka)",
      type: "number",
      width: 6,
      required: true,
      min: 0,
      value: shopPolicy.defaultShippingPrice,
      help: "Primenjuje se na porudžbine bez glomaznih artikala (za njih se cena dostave dogovara).",
    },
    {
      name: "orderCommissionGraceDays",
      label: "Rok pre odobravanja provizije partnera (dani)",
      type: "number",
      width: 6,
      required: true,
      min: 0,
      value: shopPolicy.orderCommissionGraceDays,
      help: "Toliko dana posle dostave porudžbina se sama završava (pravo na odustanak je 14 dana). Provizija partnera se priznaje tek kada je porudžbina završena.",
    },

    // ---- Plaćanje i recenzije ----
    {
      sectionTitle: "Plaćanje i recenzije",
      name: "cardPaymentsEnabled",
      label: "Plaćanje karticom",
      type: "select",
      width: 4,
      required: true,
      value: values.paymentPolicy?.cardEnabled ? "1" : "0",
      options: [
        { value: "0", label: "Isključeno (samo keš i na račun)" },
        { value: "1", label: "Uključeno" },
      ],
      help: "Dodaje karticu kao način plaćanja pri evidentiranju uplate. Ne uključuje plaćanje karticom na sajtu.",
    },
    {
      name: "reviewRequestsEnabled",
      label: "Molba za recenziju posle tretmana",
      type: "select",
      width: 4,
      required: true,
      value: values.reviewPolicy?.enabled === false ? "0" : "1",
      options: [
        { value: "1", label: "Uključena" },
        { value: "0", label: "Isključena" },
      ],
      help: "Šalje se u mejlu zahvalnice kada se termin označi kao završen, najviše jednom u 90 dana istom klijentu.",
    },
    {
      name: "googleReviewUrl",
      label: "Google link za recenziju",
      type: "text",
      width: 4,
      required: false,
      value: values.reviewPolicy?.googleUrl || "",
      help: "Google Business Profile > Zatraži recenzije > kopiraj link. Dok je prazno, mejl vodi samo na utisak na sajtu.",
    },

    // ---- Valuta ----
    // Display-only (see currency.util.js) - ne menja podatke u bazi, samo
    // kako se cena prikazuje.
    {
      sectionTitle: "Valuta",
      name: "currencyCode",
      label: "Kod valute",
      type: "text",
      width: 4,
      required: true,
      value: currency.code || "RSD",
      help: "Npr. RSD, EUR, USD.",
    },
    {
      name: "currencySymbol",
      label: "Simbol/oznaka za prikaz",
      type: "text",
      width: 4,
      required: true,
      value: currency.symbol || "RSD",
      help: "Npr. RSD, €, $.",
    },
    {
      name: "currencySymbolPosition",
      label: "Pozicija oznake",
      type: "select",
      width: 4,
      required: true,
      value: currency.symbolPosition || "after",
      options: [
        { value: "after", label: "Posle iznosa (100 RSD)" },
        { value: "before", label: "Pre iznosa ($100)" },
      ],
    },
  ];

  // ---- Radno vreme (prikaz na sajtu) ----
  // Rendered as its OWN <form> (posting to /admin/sajt/radno-vreme, a
  // different route/controller action than the fields above) - deliberately
  // kept OUT of the `fields` array above, which drives the single generic
  // <form> admin/_form.ejs renders. See site-settings.ejs for why this page
  // needed a dedicated, hand-authored view instead of the generic one every
  // other admin/_form.ejs-driven page uses (in short: three independent
  // <form>s on one page, and admin/_form.ejs only ever renders one).
  //
  // Fixed 7-row shape (never add/remove a day, unlike Employee.workingHours'
  // "schedule" field type) - see site-settings.model.js's WorkingHoursDaySchema
  // and admin-day-hours.js for the client-side counterpart of this "day-hours"
  // field type.
  const workingHoursField = {
    name: "workingHours",
    label: "Radno vreme (prikaz na sajtu)",
    type: "day-hours",
    days: DAYS_OF_WEEK.map((d) => ({ value: d, label: translateDay(d) })),
    value: values.workingHours && values.workingHours.length === 7 ? values.workingHours : defaultWorkingHoursValue(),
    help: "Ovo je INFORMATIVNI raspored prikazan posetiocima (kontakt strana, footer, SEO) - ne utiče na to koji termini se mogu zakazati (to i dalje zavisi od radnog vremena svakog zaposlenog).",
  };

  // ---- Neradni dani / praznici ----
  // Also its own <form> (posting to /admin/sajt/neradni-dani). Reuses the
  // existing generic "repeater" field type/admin-repeater.js as-is - this
  // shape (a variable-length list of {date, reason, recurringYearly} rows) is
  // exactly what that widget was already built for.
  const closedDatesField = {
    name: "closedDates",
    label: "Neradni dani / praznici",
    type: "repeater",
    addLabel: "Dodaj neradni dan",
    itemFields: [
      { name: "date", label: "Datum", type: "date", required: true },
      { name: "reason", label: "Razlog (opciono)", type: "text" },
      { name: "recurringYearly", label: "Ponavlja se svake godine", type: "checkbox" },
    ],
    // A repeater's "date" subfield renders as a plain <input type="date">
    // (admin-repeater.js's default branch), which only accepts/pre-fills a
    // bare "YYYY-MM-DD" string - NOT a Date object's default toString(). The
    // stored value (site-settings.service.js's updateClosedDates always saves
    // a real Date) has to be re-formatted here the same way
    // coupon.presenter.js's own validFrom/validUntil date fields already do,
    // or every existing row would silently render with an empty date picker.
    value: (values.closedDates || []).map((cd) => ({
      date: toDateInputValue(cd.date),
      reason: cd.reason || "",
      recurringYearly: !!cd.recurringYearly,
    })),
    help: "Ovi datumi blokiraju ZAKAZIVANJE za sve zaposlene (praznik, kolektivni godišnji odmor...), bez obzira na nečije lično radno vreme.",
  };

  // Grupe polja vezane za modul koji ovaj deployment nema se ne prikazuju (i ne šalju se nazad
  // u formi, pa ostaju netaknute u bazi).
  const GROUP_MODULE = { "Politika zakazivanja": "booking", "Provizija": "booking", "Dostava i provizije": "shop" };
  const GROUP_TAB = {
    "Politika zakazivanja": "zakazivanje",
    "Provizija": "zakazivanje",
    "Naslovna slika": "firma",
    "Podaci o firmi": "firma",
    "Dostava i provizije": "prodavnica",
    "Plaćanje i recenzije": "prodavnica",
    "Valuta": "prodavnica",
  };
  let currentGroup = null;
  const visibleFields = fields
    .map((field) => {
      if (field.sectionTitle) currentGroup = field.sectionTitle;
      return { ...field, group: currentGroup, tab: GROUP_TAB[currentGroup] };
    })
    .filter(({ group }) => !GROUP_MODULE[group] || FEATURES[GROUP_MODULE[group]]);

  // Prva tri taba su JEDNA forma (jedno dugme čuva sva tri), radno vreme i neradni dani imaju svoje.
  const mainTabs = [
    { id: "zakazivanje", label: "Zakazivanje" },
    { id: "firma", label: "Firma" },
    { id: "prodavnica", label: FEATURES.shop ? "Prodavnica i plaćanje" : "Plaćanje" },
  ].filter((tab) => visibleFields.some((field) => field.tab === tab.id));

  return {
    formAction: "/admin/sajt",
    formEnctype: "multipart/form-data",
    isEdit: true,
    fields: visibleFields,
    mainTabs,
    tabs: [
      ...mainTabs,
      { id: "radno-vreme", label: "Radno vreme" },
      ...(FEATURES.booking ? [{ id: "neradni-dani", label: "Neradni dani" }] : []),
    ],
    submitLabel: "Sačuvaj izmene",
    cancelUrl: "/admin",
    workingHoursField,
    workingHoursFormAction: "/admin/sajt/radno-vreme",
    // blokira samo ZAKAZIVANJE - bez booking modula nema čemu
    closedDatesField: FEATURES.booking ? closedDatesField : null,
    closedDatesFormAction: "/admin/sajt/neradni-dani",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Podešavanja sajta", url: null },
    ],
  };
}

export default { prepareSiteSettingsFormData };
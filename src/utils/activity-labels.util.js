// Serbian labels for the customer-facing "Aktivnost" tab.
//
// This is an allow-list on purpose: the customer sees ONLY actions listed here. Admin-side
// entries (who approved what, internal notes, permission changes) and anything not yet
// labelled stay invisible to them, so a new internal audit action can never leak into the
// account view just because nobody thought about it.
export const USER_VISIBLE_ACTIONS = Object.freeze({
  // account & security
  USER_REGISTERED: "Napravljen nalog",
  ACCOUNT_VERIFIED: "Nalog potvrđen",
  LOGIN_SUCCEEDED: "Prijava na nalog",
  LOGIN_FAILED: "Neuspešan pokušaj prijave",
  LOGOUT: "Odjava sa naloga",
  PASSWORD_CHANGED: "Promenjena lozinka",
  PASSWORD_RESET_REQUESTED: "Zatraženo resetovanje lozinke",
  PASSWORD_RESET: "Lozinka resetovana",
  PASSWORD_SET: "Postavljena lozinka",
  TWO_FACTOR_ENABLED: "Uključena dvostepena provera",
  TWO_FACTOR_CODES_REGENERATED: "Napravljeni novi kodovi za oporavak",
  TWO_FACTOR_RESET: "Resetovana dvostepena provera",
  ACCOUNT_DEACTIVATED: "Nalog deaktiviran",
  USER_SETTINGS_UPDATED: "Izmenjena podešavanja naloga",
  PROFILE_UPDATED: "Izmenjen profil",
  USER_ADDRESS_ADDED: "Dodata adresa",
  USER_ADDRESS_REMOVED: "Uklonjena adresa",
  USER_DEFAULT_ADDRESS_CHANGED: "Promenjena podrazumevana adresa",
  // shop
  CART_ITEM_ADDED: "Proizvod dodat u korpu",
  CART_ITEM_UPDATED: "Izmenjena količina u korpi",
  CART_ITEM_REMOVED: "Proizvod uklonjen iz korpe",
  COUPON_APPLIED: "Unet kupon",
  COUPON_REMOVED: "Uklonjen kupon",
  CHECKOUT_SUBMITTED: "Poslata porudžbina na potvrdu",
  ORDER_CONFIRMED_BY_CUSTOMER: "Porudžbina potvrđena",
  ORDER_CANCELLED: "Porudžbina otkazana",
  // booking
  BOOKING_CREATED: "Zakazan termin",
  APPOINTMENT_CANCELLED: "Termin otkazan",
  APPOINTMENT_RESCHEDULED: "Termin pomeren",
  // forms
  CONTACT_SUBMITTED: "Poslata poruka preko kontakt forme",
  TESTIMONIAL_SUBMITTED: "Poslat utisak",
  NEWSLETTER_SUBSCRIBED: "Prijava na newsletter",
  NEWSLETTER_UNSUBSCRIBED: "Odjava sa newslettera",
});

export function getUserActionLabel(action) {
  return USER_VISIBLE_ACTIONS[action] || null;
}

export function isUserVisibleAction(action) {
  return Object.prototype.hasOwnProperty.call(USER_VISIBLE_ACTIONS, action);
}

// ---- admin side (audit log) ----
// ~150 action codes exist; hand-writing a sentence for each is how labels end up missing the day a new
// action is added. So: <ENTITY>_<CREATED|UPDATED|DELETED> labels are composed from an entity word (with its
// grammatical gender, for "kreiran/kreirana/kreirano") and everything else that is not obvious is listed
// explicitly. Anything still unknown falls back to the raw code, so nothing ever disappears.
const ENTITIES = {
  APPOINTMENT: ["Termin", "m"], BUSINESS_PARTNER: ["Poslovni partner", "m"], CAMPAIGN: ["Kampanja", "f"], CATEGORY: ["Kategorija", "f"],
  COUPON: ["Kupon", "m"], EMPLOYEE: ["Zaposleni", "m"], EXPERT: ["Stručnjak", "m"], MATERIAL: ["Materijal", "m"], PACKAGE: ["Paket", "m"],
  PACKAGE_PURCHASE: ["Kupljen paket", "m"], PARTNER: ["Saradnik", "m"], POST: ["Objava", "f"], PRODUCT: ["Proizvod", "m"], RESOURCE: ["Resurs", "m"],
  ROLE: ["Rola", "f"], SERVICE: ["Usluga", "f"], TAG: ["Oznaka", "f"], USER: ["Korisnik", "m"], WHEEL: ["Točak", "m"], WHEEL_PRIZE: ["Nagrada na točku", "f"],
  TESTIMONIAL: ["Utisak", "m"], LEAD: ["Lead", "m"], SUBSCRIBER: ["Pretplatnik", "m"], API_TOKEN: ["API token", "m"],
};
const PARTICIPLES = { CREATED: ["kreiran", "kreirana", "kreirano"], UPDATED: ["izmenjen", "izmenjena", "izmenjeno"], DELETED: ["obrisan", "obrisana", "obrisano"] };
const GENDER_INDEX = { m: 0, f: 1, n: 2 };

const ADMIN_ACTION_LABELS = Object.freeze({
  APPOINTMENT_COMPLETED: "Termin završen", APPOINTMENT_CONFIRMED: "Termin potvrđen", APPOINTMENT_REJECTED: "Termin odbijen",
  APPOINTMENT_NO_SHOW: "Klijent se nije pojavio", APPOINTMENT_REASSIGNED: "Termin dodeljen drugom terapeutu", APPOINTMENT_REOPENED: "Termin ponovo otvoren",
  APPOINTMENT_MANUALLY_CREATED: "Termin ručno kreiran", ORDER_MANUALLY_CREATED: "Porudžbina ručno kreirana",
  API_TOKEN_DENIED: "API token odbijen", API_TOKEN_REVOKED: "API token opozvan",
  BUSINESS_REPORT_DOWNLOADED: "Preuzet poslovni izveštaj", CAMPAIGN_SENT: "Kampanja poslata",
  COMMISSION_GRACE_PERIOD_SWEPT: "Provizije obračunate nakon grejs perioda", CONTACT_STATUS_CHANGED: "Promenjen status poruke",
  EMPLOYEE_SREDIME_CALENDAR_SYNCED: "SrediMe kalendar sinhronizovan", EMPLOYEE_WORKING_HOURS_UPDATED: "Radno vreme zaposlenog izmenjeno",
  EMPLOYEE_TIME_OFF_CREATED: "Dodata nedostupnost zaposlenog", EMPLOYEE_TIME_OFF_DELETED: "Uklonjena nedostupnost zaposlenog",
  FILE_UPLOADED: "Otpremljen fajl", LEADS_EXPORTED: "Izvezeni leadovi", PERMISSION_DENIED: "Odbijen pristup (nema dozvolu)",
  ORDER_CONTACT_INFO_UPDATED: "Izmenjeni kontakt podaci porudžbine", ORDER_REOPENED: "Porudžbina ponovo otvorena",
  ORDER_STATUS_COMPLETED: "Porudžbina završena", ORDER_STATUS_DELIVERED: "Porudžbina dostavljena", ORDER_STATUS_PROCESSING: "Porudžbina u obradi",
  ORDER_STATUS_REFUNDED: "Porudžbini vraćen novac", ORDER_STATUS_RETURNED: "Porudžbina vraćena", ORDER_STATUS_SHIPPED: "Porudžbina poslata",
  PACKAGE_GALLERY_UPDATED: "Galerija paketa izmenjena", PACKAGE_PURCHASE_CANCELLED: "Kupljen paket otkazan", PACKAGE_SEO_UPDATED: "SEO paketa izmenjen",
  PAYOUT_APPROVED: "Isplata odobrena", PAYOUT_PAID: "Isplata isplaćena", PAYOUT_RECORDED_DIRECTLY: "Isplata uneta direktno", PAYOUT_REJECTED: "Isplata odbijena", PAYOUT_REQUESTED: "Zatražena isplata",
  POST_SEO_UPDATED: "SEO objave izmenjen", POST_STATUS_CHANGED: "Promenjen status objave",
  PRODUCT_DETAILS_MEDIA_UPDATED: "Mediji proizvoda izmenjeni", PRODUCT_DRAFT_CREATED: "Nacrt proizvoda kreiran", PRODUCT_GALLERY_UPDATED: "Galerija proizvoda izmenjena", PRODUCT_SEO_UPDATED: "SEO proizvoda izmenjen",
  SERVICE_DRAFT_CREATED: "Nacrt usluge kreiran", SERVICE_GALLERY_UPDATED: "Galerija usluge izmenjena", SERVICE_PACKAGES_UPDATED: "Varijante usluge izmenjene", SERVICE_SEO_UPDATED: "SEO usluge izmenjen",
  SITE_CONTENT_PAGE_SEO_UPDATED: "SEO stranice sajta izmenjen", SITE_CONTENT_WHY_US_UPDATED: "Sekcija Zašto mi izmenjena",
  SITE_SETTINGS_CLOSED_DATES_UPDATED: "Neradni dani izmenjeni", SITE_SETTINGS_UPDATED: "Podešavanja sajta izmenjena", SITE_SETTINGS_WORKING_HOURS_UPDATED: "Radno vreme salona izmenjeno",
  TEMPORARY_ORDERS_EXPIRED_CLEANED_UP: "Istekle privremene porudžbine očišćene", TEMPORARY_ORDER_CONFIRMED_BY_ADMIN: "Privremena porudžbina potvrđena", TEMPORARY_ORDER_SHIPPING_SET: "Postavljena dostava privremene porudžbine",
  TESTIMONIAL_APPROVED: "Utisak odobren", TESTIMONIAL_REJECTED: "Utisak odbijen", TESTIMONIAL_DELETED: "Utisak obrisan", COUPON_USE_RELEASED: "Upotreba kupona oslobođena",
  USER_ANONYMIZED: "Podaci korisnika anonimizovani", USER_ROLE_CHANGED: "Promenjena rola korisnika", USER_STATUS_CHANGED: "Promenjen status korisnika", USER_VERIFIED_BY_ADMIN: "Korisnik potvrđen od strane admina",
});

export function getAdminActionLabel(action) {
  if (!action) return action;
  if (USER_VISIBLE_ACTIONS[action]) return USER_VISIBLE_ACTIONS[action];
  if (ADMIN_ACTION_LABELS[action]) return ADMIN_ACTION_LABELS[action];
  const m = /^(.*)_(CREATED|UPDATED|DELETED)$/.exec(action);
  if (m && ENTITIES[m[1]]) {
    const [word, gender] = ENTITIES[m[1]];
    return `${word} ${PARTICIPLES[m[2]][GENDER_INDEX[gender]]}`;
  }
  return action;
}

// "Mozilla/5.0 (X11; Linux x86_64) ... Chrome/120 Safari/537" -> "Chrome · Linux". The full string is long and
// makes audit rows several lines tall; it stays available as a tooltip on the cell.
export function shortUserAgent(ua) {
  if (!ua || ua === "-") return "-";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /curl\//i.test(ua) ? "curl" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux|X11/.test(ua) ? "Linux" : null;
  if (!browser && !os) return ua.length > 40 ? ua.slice(0, 40) + "…" : ua;
  return [browser, os].filter(Boolean).join(" · ");
}

export default { USER_VISIBLE_ACTIONS, getUserActionLabel, isUserVisibleAction, getAdminActionLabel, shortUserAgent };

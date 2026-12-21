import BUSINESS from "../config/business.config.js";
import employeeService from "../services/employee.service.js";
import runtimeSettingsCache from "../config/runtime-settings.cache.js";
import { FEATURES } from "../config/features.config.js";
import { findGoogleProfileUrl } from "../utils/google-profile.util.js";

// Rendered once per request into every page via res.locals.orgJsonLd (set in
// locals.config.js) - unlike generateSeo()'s per-type builders, this doesn't vary
// by page, so it doesn't go through that registry.
//
// openingHoursSpecification prefers the admin-editable, salon-wide FIXED
// schedule (site-settings.model.js's workingHours - see admin/sajt) once one
// has actually been configured (hasFixedWorkingHours() - "unconfigured" means
// every day still defaults to isOpen: false), and only falls back to
// employeeService.getAggregateBusinessHours() - hours derived from whichever
// employees happen to have a shift that day - when the admin hasn't set fixed
// hours yet. Same reasoning as before for why a derived fallback exists at
// all (there's no fixed schedule to hardcode by default), but a real,
// intentional salon schedule is now allowed to take over once one exists,
// since "when are we open" is a business decision an admin should be able to
// state directly rather than always inferring it from who happens to be
// scheduled. getAggregateBusinessHours() stays cached in-memory
// (employee.service.js) and getWorkingHours()/hasFixedWorkingHours() are
// synchronous cache reads (runtime-settings.cache.js) - neither path costs a
// DB round trip on a normal request.
async function resolveOpeningHours() {
  if (runtimeSettingsCache.hasFixedWorkingHours()) {
    return runtimeSettingsCache
      .getWorkingHours()
      .filter((wh) => wh.isOpen)
      .map((wh) => ({
        dayOfWeek: wh.day.charAt(0).toUpperCase() + wh.day.slice(1),
        opens: wh.from,
        closes: wh.to,
      }));
  }
  // bez booking modula nema zaposlenih sa smenama - nema šta da se izvede
  return FEATURES.booking ? employeeService.getAggregateBusinessHours() : [];
}

// Polje "Alternativni naziv" u podešavanjima može da sadrži više naziva odvojenih zarezom
// (npr. "Beauty Medica, Estetika Lab"): jedan naziv ostaje običan string, više njih postaje niz,
// što schema.org dozvoljava. Prazno / samo razmaci => null (polje se izostavlja).
export function alternateNames(value) {
  if (!value) return null;
  const names = [...new Set(String(value).split(/[,;]/).map((n) => n.trim()).filter(Boolean))];
  if (names.length === 0) return null;
  return names.length === 1 ? names[0] : names;
}

export async function buildOrganizationJsonLd(req) {
  const base = `${req.protocol}://${req.get("host")}`;
  const hours = await resolveOpeningHours();

  return {
    "@context": "https://schema.org",
    "@type": FEATURES.booking ? "HealthAndBeautyBusiness" : FEATURES.shop ? "Store" : "Organization",
    name: BUSINESS.name,
    legalName: BUSINESS.legalName,
    ...(alternateNames(BUSINESS.alternateName) ? { alternateName: alternateNames(BUSINESS.alternateName) } : {}),
    url: base,
    ...(BUSINESS.email ? { email: BUSINESS.email } : {}),
    ...(BUSINESS.phone ? { telephone: BUSINESS.phone } : {}),
    // aparati / poslovna saradnja imaju poseban broj - schema.org ContactPoint
    ...(BUSINESS.b2bPhone
      ? { contactPoint: [{ "@type": "ContactPoint", telephone: BUSINESS.b2bPhone, contactType: "sales", areaServed: "RS", availableLanguage: ["sr"] }] }
      : {}),
    // PIB / matični broj aren't assigned yet (business registration pending),
    // so these are omitted entirely rather than emitted as null/empty -
    // schema.org validators flag empty required-looking fields, and an
    // absent property is the correct way to say "not applicable yet".
    // taxID is schema.org's dedicated field for PIB. Matični broj has no
    // dedicated schema.org property (it isn't a VAT number, so vatID would
    // be a misuse), so it goes through the generic identifier/PropertyValue
    // pattern instead, tagged so it's unambiguous in the JSON-LD output.
    ...(BUSINESS.taxId ? { taxID: BUSINESS.taxId } : {}),
    ...(BUSINESS.registrationNumber
      ? {
          identifier: {
            "@type": "PropertyValue",
            propertyID: "MB",
            value: BUSINESS.registrationNumber,
          },
        }
      : {}),
    image: `${base}${BUSINESS.logo}`,
    logo: `${base}${BUSINESS.logo}`,
    // Nova (white-label) instanca može još da nema adresu/koordinate - prazna polja se izostavljaju.
    ...(BUSINESS.address.streetAddress
      ? {
          address: {
            "@type": "PostalAddress",
            streetAddress: BUSINESS.address.streetAddress,
            addressLocality: BUSINESS.address.addressLocality,
            postalCode: BUSINESS.address.postalCode,
            addressCountry: BUSINESS.address.addressCountry,
          },
        }
      : {}),
    ...(Number.isFinite(BUSINESS.geo?.latitude) && Number.isFinite(BUSINESS.geo?.longitude)
      ? { geo: { "@type": "GeoCoordinates", latitude: BUSINESS.geo.latitude, longitude: BUSINESS.geo.longitude } }
      : {}),
    ...(BUSINESS.sameAs.length ? { sameAs: BUSINESS.sameAs } : {}),
    // link ka Google Business profilu / mapi - isti entitet koji Google već zna (NAP mora da se poklapa)
    ...(findGoogleProfileUrl(BUSINESS.sameAs) ? { hasMap: findGoogleProfileUrl(BUSINESS.sameAs) } : {}),
    ...(hours.length
      ? {
          openingHoursSpecification: hours.map((h) => ({
            "@type": "OpeningHoursSpecification",
            dayOfWeek: h.dayOfWeek,
            opens: h.opens,
            closes: h.closes,
          })),
        }
      : {}),
  };
}

export default { buildOrganizationJsonLd };
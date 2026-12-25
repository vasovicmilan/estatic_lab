import { formatDateTime } from "../../utils/date.time.util.js";
import { formatMoney } from "../../utils/price.util.js";
import { formatImage } from "../../utils/image-format.util.js";
import { CLUB_PATH, CLUB_PUBLIC_NAME } from "../../config/club.config.js";

const priceLabel = (event) => {
  if (event.type === "redovni") return event.visibility === "members" ? "Dolazak sa članske kartice" : "Članovima dolazak sa kartice";
  return event.price > 0 ? formatMoney(event.price) : "Besplatno";
};

const card = (event) => ({
  url: `${CLUB_PATH}/dogadjaji/${event.slug}`,
  name: event.name,
  text: event.shortDescription || "",
  category: event.category?.name || "",
  membersOnly: event.visibility === "members",
  price: priceLabel(event),
  duration: `${event.durationMinutes} min`,
  image: formatImage(event.coverImage),
});

const term = (s) => ({ id: String(s._id), when: formatDateTime(s.startsAt), hosts: (s.hosts || []).map((u) => u.firstName).filter(Boolean).join(", "), free: Math.max(s.capacity - s.registeredCount, 0) });

export function prepareClubPageData({ events, sessions }, content) {
  return {
    name: CLUB_PUBLIC_NAME,
    path: CLUB_PATH,
    ...content,
    events: events.map(card),
    sessions: sessions.slice(0, 12).map((s) => ({ ...term(s), name: s.event.name, url: `${CLUB_PATH}/dogadjaji/${s.event.slug}`, membersOnly: s.event.visibility === "members" })),
    breadcrumbs: [{ label: "Početna", url: "/" }, { label: CLUB_PUBLIC_NAME, url: null }],
  };
}

export function prepareEventPageData({ event, sessions }, access, mine = []) {
  const signed = new Set(mine.map((m) => String(m.session._id)));
  return {
    ...card(event),
    paragraphs: String(event.description || "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
    sessions: sessions.map((s) => ({ ...term(s), signed: signed.has(String(s._id)) })),
    allowed: access.allowed,
    reason: access.reason || "",
    usesVisit: event.type === "redovni" && Boolean(access.card),
    breadcrumbs: [{ label: "Početna", url: "/" }, { label: CLUB_PUBLIC_NAME, url: CLUB_PATH }, { label: event.name, url: null }],
  };
}

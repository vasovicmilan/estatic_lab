import { FEATURES } from "../config/features.config.js";
import { CLUB_PUBLIC_NAME } from "../config/club.config.js";

// A question about the club arrives through the regular contact form, the same way a "poklon vaučer"
// request does: /kontakt?tema=Klub Zdrav Doručak shows two extra fields. Nothing new is stored,
// the choice is written into the (encrypted) message text.

export const CLUB_TOPIC = CLUB_PUBLIC_NAME;
// older links on the site use the short form
const TOPIC_ALIASES = [CLUB_TOPIC, "Klub"];

export const CLUB_INTEREST_OPTIONS = [
  { value: "dorucak", label: "Zdrav doručak" },
  { value: "merenje", label: "Prvo merenje i analiza kože" },
  { value: "clanstvo", label: "Članstvo u klubu" },
  { value: "druzenja", label: "Druženja i radionice (skin i šejk party)" },
];
export const CLUB_TIME_OPTIONS = [
  { value: "7", label: "Oko 7:00" },
  { value: "830", label: "Oko 8:30" },
  { value: "10", label: "Oko 10:00" },
  { value: "svejedno", label: "Svejedno mi je" },
];

const norm = (s) => String(s ?? "").trim().toLowerCase();
const labelOf = (options, value) => options.find((o) => o.value === value)?.label || null;

export const isClubTopic = (topic) => !!FEATURES.club && TOPIC_ALIASES.some((t) => norm(t) === norm(topic));

/** True when the form already says what the person wants, so free text is not needed. */
export const hasClubChoice = (body = {}) => isClubTopic(body.topic) && !!labelOf(CLUB_INTEREST_OPTIONS, body.clubInterest);

export function composeClubMessage(body = {}) {
  const text = String(body.message ?? "").trim();
  if (!hasClubChoice(body)) return text;
  const time = labelOf(CLUB_TIME_OPTIONS, body.clubTime);
  const lines = [`--- ${CLUB_PUBLIC_NAME} ---`, `Zanima me: ${labelOf(CLUB_INTEREST_OPTIONS, body.clubInterest)}`];
  if (time) lines.push(`Termin koji mi odgovara: ${time}`);
  return [text, lines.join("\n")].filter(Boolean).join("\n\n");
}

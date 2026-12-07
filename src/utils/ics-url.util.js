import dns from "node:dns/promises";
import net from "node:net";

// Zaštita od SSRF-a za SrediMe ICS adresu: adresu upisuje admin, a server je sam preuzima
// u pozadini, pa bez provere bi mogla da pokaže na lokalnu ili internu mrežu (npr. na
// 127.0.0.1, na adresu sa metapodacima servera ili na drugi servis iza nginx-a).
// Tri sloja: (1) oblik adrese i dozvoljeni domeni, (2) provera da domen ne pokazuje na
// privatnu adresu, (3) preusmeravanja se prate ručno i svaki korak prolazi kroz 1 i 2.

const DEFAULT_ALLOWED_HOSTS = ["sredime.rs", "sredime.com"];
const MAX_REDIRECTS = 3;
const MAX_FEED_BYTES = 5 * 1024 * 1024;

// Čita se pri svakom pozivu (ne pri učitavanju modula) da bi se promena u .env videla posle
// restarta, a testovi mogli da je menjaju.
export function getAllowedIcsHosts() {
  const raw = process.env.SREDIME_ICS_ALLOWED_HOSTS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_ALLOWED_HOSTS;
  return raw
    .split(",")
    .map((host) => host.trim().toLowerCase().replace(/^\*?\./, ""))
    .filter(Boolean);
}

function hostMatches(hostname, allowedHosts) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

// Vraća poruku o grešci ili null ako je adresa prihvatljiva. Poruka je na srpskom jer se
// prikazuje u formi.
export function getIcsUrlProblem(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    return "Adresa mora biti validan https:// link";
  }
  if (url.protocol !== "https:") return "Adresa mora početi sa https://";
  if (url.username || url.password) return "Adresa ne sme sadržati korisničko ime ili lozinku";
  if (url.port && url.port !== "443") return "Adresa ne sme koristiti poseban port";
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, ""))) return "Adresa mora koristiti naziv domena, a ne IP adresu";
  const allowed = getAllowedIcsHosts();
  if (!hostMatches(url.hostname, allowed)) {
    return `Adresa mora biti sa dozvoljenog domena (${allowed.join(", ")})`;
  }
  return null;
}

export function isAllowedIcsUrl(value) {
  return getIcsUrlProblem(value) === null;
}

// true za adrese koje nikad ne smeju biti odredište: loopback, privatne mreže, link-local
// (uključuje 169.254.169.254, adresu sa metapodacima u oblaku), CGNAT, multicast, rezervisane
// i IPv6 ekvivalenti (uključujući IPv4 upisan unutar IPv6).
export function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return (
      lower === "::" ||
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      /^fe[89ab]/.test(lower) ||
      lower.startsWith("ff") ||
      lower.startsWith("2001:db8")
    );
  }
  return true; // nije prepoznata kao IP adresa - ne propuštati
}

async function assertPublicHost(hostname) {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records.length) throw new Error("ICS adresa se ne može razrešiti");
  for (const { address } of records) {
    if (isPrivateAddress(address)) {
      throw new Error("ICS adresa pokazuje na internu adresu i zato je odbijena");
    }
  }
}

async function readLimitedText(response) {
  const declared = Number(response.headers.get("content-length"));
  if (declared > MAX_FEED_BYTES) throw new Error("ICS fajl je prevelik");
  const text = await response.text();
  if (text.length > MAX_FEED_BYTES) throw new Error("ICS fajl je prevelik");
  return text;
}

// Preuzima ICS tekst. Svaka adresa na putu (i posle preusmeravanja) mora da prođe proveru
// oblika i domena, a njen domen ne sme da pokazuje na internu adresu.
export async function fetchIcsText(urlString, { signal } = {}) {
  let current = String(urlString).trim();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const problem = getIcsUrlProblem(current);
    if (problem) throw new Error(`ICS adresa je odbijena: ${problem}`);
    await assertPublicHost(new URL(current).hostname);

    const response = await fetch(current, { signal, redirect: "manual", headers: { Accept: "text/calendar, text/plain, */*" } });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("ICS adresa je preusmerena bez odredišta");
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok) throw new Error(`ICS adresa je vratila status ${response.status}`);
    return readLimitedText(response);
  }
  throw new Error("ICS adresa ima previše preusmeravanja");
}

export default { getAllowedIcsHosts, getIcsUrlProblem, isAllowedIcsUrl, isPrivateAddress, fetchIcsText };

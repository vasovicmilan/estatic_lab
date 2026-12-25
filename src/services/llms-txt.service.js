import serviceService from "./service.service.js";
import packageService from "./package.service.js";
import postService from "./post.service.js";
import categoryService from "./category.service.js";
import siteContentService from "./site-content.service.js";
import BUSINESS from "../config/business.config.js";
import { logError } from "../utils/logger.util.js";
import { FEATURES } from "../config/features.config.js";
import { CLUB_PUBLIC_NAME, CLUB_PATH } from "../config/club.config.js";

// llms.txt (https://llmstxt.org) is a plain-markdown index aimed at LLM crawlers
// and answer engines (ChatGPT/Perplexity/Claude-style browsing, Google's AI
// Overviews, etc.) rather than classic search bots - the same role robots.txt/
// sitemap.xml play for traditional crawlers, but written in prose+links an LLM
// can summarize directly instead of a machine-only format. Generated from live
// data (same pattern as sitemap.service.js) rather than hand-maintained, so it
// can't silently go stale as services/packages/posts change.

async function safeList(fn, label) {
  try {
    return await fn();
  } catch (error) {
    logError(`[llmsTxtService] Greška pri učitavanju "${label}" za llms.txt`, error);
    return [];
  }
}

function serviceLine(base, service) {
  const desc = service.kratakOpis ? `: ${service.kratakOpis}` : "";
  return `- [${service.naziv}](${base}/usluge/${service.slug})${desc}`;
}

function packageLine(base, pkg) {
  const desc = pkg.kratakOpis ? `: ${pkg.kratakOpis}` : "";
  return `- [${pkg.naziv}](${base}/paketi/${pkg.slug}) - ${pkg.cena}${desc}`;
}

function postLine(base, post) {
  const desc = post.kratakOpis ? `: ${post.kratakOpis}` : "";
  return `- [${post.naslov}](${base}/blog/${post.slug})${desc}`;
}

function categoryLine(base, path, category) {
  return `- [${category.naziv}](${base}${path}/${category.slug})`;
}

// Uvodni pasusi prodavnice (admin -> Tekstovi sajta -> Uvod prodavnice), bez HTML-a: ono što vlasnik
// tamo piše (npr. status distributera, garancija, servis) vide i LLM crawleri.
function plainText(html) {
  return String(html || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

// Opis firme prati uključene module (shop/blog-only instanca ne sme da tvrdi "online zakazivanje").
function describeBusiness() {
  const offers = [];
  if (FEATURES.booking) offers.push("online zakazivanje tretmana", "paketi seansi po povoljnijoj ceni");
  if (FEATURES.shop) offers.push("online prodavnica");
  if (FEATURES.blog) offers.push("blog sa stručnim tekstovima");
  const where = BUSINESS.address.addressLocality ? ` (${BUSINESS.address.addressLocality}, Srbija)` : "";
  return `${BUSINESS.legalName}${where}.${offers.length ? ` ${offers[0].charAt(0).toUpperCase()}${offers[0].slice(1)}${offers.length > 1 ? `, ${offers.slice(1).join(", ")}` : ""}.` : ""}`;
}

// Dva Instagram naloga imaju različitu publiku - LLM treba da zna koji je za šta.
function instagramLines() {
  const key = (u) => String(u).replace(/^https?:\/\/(www\.)?/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  const b2b = BUSINESS.b2bInstagram;
  const instagram = (BUSINESS.sameAs || []).filter((u) => key(u).startsWith("instagram.com/"));
  if (!b2b) return instagram.map((u) => `Instagram: ${u}`);
  return instagram.map((u) => (key(u) === key(b2b) ? `Instagram za aparate i saradnju (B2B): ${u}` : `Instagram salona: ${u}`));
}

export async function generateLlmsTxt(base) {
  // Same reasoning as sitemap.service.js/index.service.js - a disabled
  // module's data isn't fetched at all, and (for "Prodavnica" specifically,
  // see below) its whole section is skipped, not just left empty - a
  // section header with no items and a dead link to a 404-ing /prodavnica
  // would be worse than no section at all.
  const [servicesResult, packagesResult, postsResult, productCategories, shopIntro] = await Promise.all([
    FEATURES.booking ? safeList(() => serviceService.findActiveServices({ page: 1, limit: 100 }), "usluge") : Promise.resolve({ data: [] }),
    FEATURES.booking ? safeList(() => packageService.findActivePackages({ page: 1, limit: 50 }), "paketi") : Promise.resolve({ data: [] }),
    FEATURES.blog ? safeList(() => postService.findPublishedPosts({ page: 1, limit: 10 }), "blog") : Promise.resolve({ data: [] }),
    FEATURES.shop ? safeList(() => categoryService.getPublicCategories("product"), "kategorije prodavnice") : Promise.resolve([]),
    FEATURES.shop ? safeList(() => siteContentService.getShopIntro(), "uvod prodavnice") : Promise.resolve(null),
  ]);

  const services = servicesResult.data || [];
  const packages = packagesResult.data || [];
  const posts = postsResult.data || [];

  const lines = [
    `# ${BUSINESS.name}`,
    "",
    `> ${describeBusiness()}`,
    "",
    `Kontakt: ${[BUSINESS.email, BUSINESS.phone, BUSINESS.address.full].filter(Boolean).join(" | ")}`,
    ...(BUSINESS.b2bPhone ? [`Aparati i saradnja (B2B): ${BUSINESS.b2bPhone}`] : []),
    ...instagramLines(),
    "",
  ];

  if (services.length > 0) {
    lines.push("## Usluge", "");
    services.forEach((service) => lines.push(serviceLine(base, service)));
    lines.push("", `Sve usluge: ${base}/usluge`, "");
  }

  if (packages.length > 0) {
    lines.push("## Paketi", "");
    packages.forEach((pkg) => lines.push(packageLine(base, pkg)));
    lines.push("", `Svi paketi: ${base}/paketi`, "");
  }

  if (FEATURES.shop) {
    lines.push("## Prodavnica", "");
    // safeList vraća [] kad učitavanje ne uspe, pa paragraphs tada ne postoji.
    (shopIntro?.paragraphs || []).map(plainText).filter(Boolean).forEach((paragraph) => lines.push(paragraph, ""));
    if (productCategories.length > 0) {
      productCategories.forEach((category) => lines.push(categoryLine(base, "/prodavnica/kategorija", category)));
      lines.push("");
    }
    lines.push(`Ceo katalog: ${base}/prodavnica`, "");
  }

  if (FEATURES.club) {
    lines.push(`## ${CLUB_PUBLIC_NAME}`, "", `- [Doručak, merenje i analiza kože, druženja i članstvo](${base}${CLUB_PATH})`, "");
  }

  if (posts.length > 0) {
    lines.push("## Blog", "");
    posts.forEach((post) => lines.push(postLine(base, post)));
    lines.push("", `Svi članci: ${base}/blog`, "");
  }

  lines.push(
    "## Ostalo",
    "",
    `- [O nama](${base}/o-nama)`,
    ...(FEATURES.team ? [`- [Naš tim](${base}/nas-tim)`] : []),
    `- [Kontakt](${base}/kontakt)`,
    `- [FAQ](${base}/faq)`,
    `- [Mapa sajta (sitemap.xml)](${base}/sitemap.xml)`,
    ""
  );

  return lines.join("\n");
}

export default { generateLlmsTxt };
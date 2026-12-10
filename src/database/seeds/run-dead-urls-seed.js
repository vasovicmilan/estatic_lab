import redirectRepo from "../../repositories/redirect.repository.js";
import { logInfo } from "../../utils/logger.util.js";

// Mrtvi URL-ovi iz pregleda logova (2026-09-17) i iz Google Search Console "Not found (404)"
// izveštaja (2026-12-07). "redirect" = 301 na stranicu koja postoji u sitemap-u, "gone" = 410 jer
// zamene nema. Skripta je bezbedna za ponovno pokretanje (upsert po sourcePath); upis se vidi na
// sajtu najkasnije za 60s (keš u redirect.service.js).
const entries = [
  { sourcePath: "/paketi/medicinski-bio-reset-5-tretmana", type: "redirect", target: "/paketi/medicinski-bioreset-5-tretmana" },
  { sourcePath: "/paketi/medicinski-bio-reset-10-tretmana", type: "redirect", target: "/paketi/medicinski-bioreset-10-tretmana" },
  { sourcePath: "/paketi/aqua-drain-360-5-tretmana", type: "redirect", target: "/paketi/aquadrain-360-5-tretmana" },
  { sourcePath: "/paketi/aqua-drain-360-10-tretmana", type: "redirect", target: "/paketi/aquadrain-360-10-tretmana" },
  { sourcePath: "/paketi/laser-sonic-face-sculpt-5-tretmana", type: "redirect", target: "/paketi/lasersonic-face-sculpt-5-tretmana" },
  { sourcePath: "/paketi/laser-sonic-face-sculpt-10-tretmana", type: "redirect", target: "/paketi/lasersonic-face-sculpt-10-tretmana" },
  { sourcePath: "/paketi/tri-active-cellu-erase-5-tretmana", type: "redirect", target: "/paketi/triactive-celluerase-5-tretmana" },
  { sourcePath: "/paketi/anticelulit-tightening-kombo-8-tretmana", type: "redirect", target: "/paketi/anticelulit-tightening-kombo-paket-od-10-tretmana" },
  { sourcePath: "/paketi/ice-blue-glow-red-carpet-2-tretmana", type: "redirect", target: "/paketi/ice-blue-glow-red-carpet-paket-od-5-tretmana" },
  { sourcePath: "/paketi/ice-blue-balance-detox-4-tretmana", type: "redirect", target: "/paketi/ice-blue-balance-detox-paket-od-5-tretmana" },
  { sourcePath: "/prodavnica/kategorija/lifting-lica", type: "redirect", target: "/prodavnica/kategorija/hifu-lifting-lica-i-tela" },
  { sourcePath: "/prodavnica/kategorija/nega-lica", type: "redirect", target: "/prodavnica/kategorija/hl-skin-nega-lica" },
  { sourcePath: "/prodavnica/kategorija/tiferono-kozmetika", type: "redirect", target: "/prodavnica/kategorija/kozmetika" },
  { sourcePath: "/prodavnica/kategorija/podmladjivanje-koze", type: "redirect", target: "/prodavnica/kategorija/aparati-i-oprema" },
  { sourcePath: "/prodavnica/kategorija/tretmani-tela", type: "redirect", target: "/prodavnica/kategorija/aparati-i-oprema" },
  { sourcePath: "/prodavnica/kategorija/oziljci-tvorevine-depilacija", type: "redirect", target: "/prodavnica/kategorija/aparati-i-oprema" },
  { sourcePath: "/prodavnica/tag/poboljsanje-elastienosti", type: "redirect", target: "/prodavnica/tag/poboljsanje-elasticnosti" },
  { sourcePath: "/blog/sta-vlasnik-salona-dobija-od-sistema-poslovne-prednosti", type: "redirect", target: "/blog/jedan-sistem-za-ceo-salon-zakazivanje-paketi-prodavnica-partneri" },
  { sourcePath: "/zakazivanje", type: "redirect", target: "/usluge" },
  { sourcePath: "/usluge/dermapulse-microneedling", type: "redirect", target: "/usluge/dermapulse-advanced-microneedling" },
  { sourcePath: "/blog/tag/relax-masaza-novi-sad", type: "gone" },
  { sourcePath: "/blog/tag/kozmeticki-salon-novi-sad", type: "gone" },
  { sourcePath: "/blog/tag/spens-novi-sad", type: "gone" },
  { sourcePath: "/blog/tag/terapeutska-masaza-novi-sad", type: "gone" },
  { sourcePath: "/usluge/tag/esma-i-masaza", type: "gone" },
  { sourcePath: "/usluge/tag/esma-favorit-beograd", type: "gone" },
  { sourcePath: "/prodavnica/tag/zatezanje-tela", type: "gone" },
  { sourcePath: "/prodavnica/tag/uklanjanje-dlaka", type: "gone" },
  { sourcePath: "/prodavnica/kategorija/elektronika", type: "gone" },
  { sourcePath: "/prodavnica/ms-bella", type: "gone" },
];

export async function seedDeadUrls() {
  const results = [];
  for (const entry of entries) {
    const saved = await redirectRepo.upsertRedirect(entry);
    results.push(saved);
  }
  return results;
}

async function run() {
  const mongoose = (await import("mongoose")).default;
  await import("dotenv/config");
  try {
    await mongoose.connect(process.env.MONGO_URI);
    logInfo("MongoDB connected (dead-urls seed run)");
    const results = await seedDeadUrls();
    logInfo("Done", { entries: results.map((r) => ({ sourcePath: r.sourcePath, type: r.type })) });
  } finally {
    await mongoose.connection.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run();
}

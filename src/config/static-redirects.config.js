// Statička preusmerenja za stare i obrisane URL-ove (prikazani kao "Not found (404)" u Google Search Console).
// Rade bez baze i bez ikakve skripte: redirect.service.js prvo proveri ovu listu, pa tek onda tabelu u bazi.
//   "redirect" = 301 na stranicu koja postoji u sitemap-u, "gone" = 410 jer zamene nema.
// Ključ je putanja bez query stringa (kao req.path). Dodaj novi red kad Search Console prijavi novi 404.
// Spisak uključuje i zapise iz database/seeds/run-dead-urls-seed.js, pa ne zavisi od toga da li je seed pokrenut.
export const STATIC_REDIRECTS = new Map([
  ["/paketi/medicinski-bio-reset-5-tretmana", { type: "redirect", target: "/paketi/medicinski-bioreset-5-tretmana" }],
  ["/paketi/medicinski-bio-reset-10-tretmana", { type: "redirect", target: "/paketi/medicinski-bioreset-10-tretmana" }],
  ["/paketi/aqua-drain-360-5-tretmana", { type: "redirect", target: "/paketi/aquadrain-360-5-tretmana" }],
  ["/paketi/aqua-drain-360-10-tretmana", { type: "redirect", target: "/paketi/aquadrain-360-10-tretmana" }],
  ["/paketi/laser-sonic-face-sculpt-5-tretmana", { type: "redirect", target: "/paketi/lasersonic-face-sculpt-5-tretmana" }],
  ["/paketi/laser-sonic-face-sculpt-10-tretmana", { type: "redirect", target: "/paketi/lasersonic-face-sculpt-10-tretmana" }],
  ["/paketi/tri-active-cellu-erase-5-tretmana", { type: "redirect", target: "/paketi/triactive-celluerase-5-tretmana" }],
  ["/paketi/anticelulit-tightening-kombo-8-tretmana", { type: "redirect", target: "/paketi/anticelulit-tightening-kombo-paket-od-10-tretmana" }],
  ["/paketi/ice-blue-glow-red-carpet-2-tretmana", { type: "redirect", target: "/paketi/ice-blue-glow-red-carpet-paket-od-5-tretmana" }],
  ["/paketi/ice-blue-balance-detox-4-tretmana", { type: "redirect", target: "/paketi/ice-blue-balance-detox-paket-od-5-tretmana" }],
  ["/prodavnica/kategorija/lifting-lica", { type: "redirect", target: "/prodavnica/kategorija/hifu-lifting-lica-i-tela" }],
  ["/prodavnica/kategorija/nega-lica", { type: "redirect", target: "/prodavnica/kategorija/hl-skin-nega-lica" }],
  ["/prodavnica/kategorija/tiferono-kozmetika", { type: "redirect", target: "/prodavnica/kategorija/kozmetika" }],
  ["/prodavnica/kategorija/podmladjivanje-koze", { type: "redirect", target: "/prodavnica/kategorija/aparati-i-oprema" }],
  ["/prodavnica/kategorija/tretmani-tela", { type: "redirect", target: "/prodavnica/kategorija/aparati-i-oprema" }],
  ["/prodavnica/kategorija/oziljci-tvorevine-depilacija", { type: "redirect", target: "/prodavnica/kategorija/aparati-i-oprema" }],
  ["/prodavnica/tag/poboljsanje-elastienosti", { type: "redirect", target: "/prodavnica/tag/poboljsanje-elasticnosti" }],
  ["/blog/sta-vlasnik-salona-dobija-od-sistema-poslovne-prednosti", { type: "redirect", target: "/blog/jedan-sistem-za-ceo-salon-zakazivanje-paketi-prodavnica-partneri" }],
  ["/zakazivanje", { type: "redirect", target: "/usluge" }],
  ["/usluge/dermapulse-microneedling", { type: "redirect", target: "/usluge/dermapulse-advanced-microneedling" }],
  ["/blog/tag/relax-masaza-novi-sad", { type: "gone" }],
  ["/blog/tag/kozmeticki-salon-novi-sad", { type: "gone" }],
  ["/blog/tag/spens-novi-sad", { type: "gone" }],
  ["/blog/tag/terapeutska-masaza-novi-sad", { type: "gone" }],
  ["/usluge/tag/esma-i-masaza", { type: "gone" }],
  ["/usluge/tag/esma-favorit-beograd", { type: "gone" }],
  ["/prodavnica/tag/zatezanje-tela", { type: "gone" }],
  ["/prodavnica/tag/uklanjanje-dlaka", { type: "gone" }],
  ["/prodavnica/kategorija/elektronika", { type: "gone" }],
  ["/prodavnica/ms-bella", { type: "gone" }],
  ["/paketi/ice-blue-anti-age-lifting-6-tretmana", { type: "redirect", target: "/paketi/ice-blue-anti-age-lifting-paket-od-5-tretmana" }],
  ["/paketi/ice-blue-deep-hydro-3-tretmana", { type: "redirect", target: "/paketi/ice-blue-deep-hydro-paket-od-5-tretmana" }],
  ["/paketi/ice-blue-deep-hydro-5-tretmana", { type: "redirect", target: "/paketi/ice-blue-deep-hydro-paket-od-5-tretmana" }],
  ["/usluge/laserska-epilacija-lasesmooth-pro-max", { type: "redirect", target: "/usluge/laserska-epilacija-lasesmooth-pro" }],
]);

export default STATIC_REDIRECTS;

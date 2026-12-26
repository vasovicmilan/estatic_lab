# Modularni Feature Flag-ovi (blog/shop/booking/club)

White-label klijenti ne kupuju uvek ceo sistem — neko hoće samo booking (zakazivanje), neko samo prodavnicu, neko samo blog, ili bilo koju kombinaciju. `ENABLED_MODULES` (u `.env`, videti `.env.example`) određuje koji delovi platforme postoje za dati deployment.

## Zašto env promenljiva, ne admin panel

Namerno je ovo **deploy-time** odluka (u `.env`), ne nešto što admin menja uživo iz panela (za razliku od valute/booking politike/provizije, koje su DB-backed u `runtime-settings.cache.js`). Koji moduli postoje se odlučuje kad se klijentov server podiže (videti `DEPLOYMENT.md` — jedan `pm2` proces po klijentu), a ne menja se svakodnevno — isključivanje booking-a nije "podešavanje", menja koji podaci i dozvole uopšte imaju smisla.

## Osnovni moduli, plus izvedeni

```
ENABLED_MODULES=blog,shop,booking   # bilo koja kombinacija, uključujući samo jedan
```

Svaka kombinacija je validna, uključujući samo jedan modul. Četvrti modul, `club`, nije uključen dok se ne navede (videti kraj dokumenta); tri iznad su podrazumevana. Nepoznata vrednost u listi ruši server odmah pri startu, sa jasnom greškom (`src/config/features.config.js`) — bolje da se ne podigne nego da tiho radi pogrešno.

Pet **izvedenih** flag-ova se ne podešava direktno, računaju se iz osnovnih modula:

| Flag | Uključen kada | Zašto |
|---|---|---|
| `coupons` | `shop` ILI `booking` | Kupon nema smisla bez bar jednog kanala na koji se primenjuje; postoji čim postoji bilo koji od ta dva |
| `partners` (afilijativni/referalni program, `/moj-partner-nalog`) | `shop` ILI `booking` | Partner zarađuje proviziju na porudžbine i/ili termine — treba mu bar jedno od to dvoje da bi imao smisla |
| `employees` (`/moj-nalog`) | `booking` | Zaposleni ispunjava termine — nema koncept zaposlenog bez booking-a |
| `vouchers` (poklon vaučeri) | `booking` | Vaučer se troši na termine i pakete; kuponi za prodavnicu rade i bez njega |
| `team` (`/nas-tim`, eksperti) | `booking` | „Naš tim“ predstavlja ljude koji izvode usluge; samoj prodavnici ili blogu ne treba |

Paketi (`/paketi`) se odnose isključivo na usluge (potvrđeno), pa su deo `booking` modula, nemaju sopstveni flag.

**Bitno**: `/saradnici` (business-partner.controller.js — marketing stranica "naši saradnici/sponzori") **nije** gejtovana nijednim flag-om — to je opšti marketing sadržaj, potpuno odvojen pojam od partnerskog (afilijativnog) programa iznad, uprkos sličnom imenu.

## Kako se primenjuje

Dva oblika, u zavisnosti od toga da li fajl služi jednom modulu ili više:

- **Gejtovanje na nivou mount-a** — kad je CEO fajl jednonadležan (npr. `booking.routes.js`), `requireModule("booking")` ide direktno na `router.use("/booking", requireModule("booking"), bookingRoutes)` u `index.routes.js`. Najjednostavnije, najčitljivije.
- **Gejtovanje po pojedinačnoj ruti** — kad fajl meša resurse iz više modula u istom router-u (npr. `admin-catalog.routes.js` služi i usluge/pakete I proizvode), `requireModule(...)` ide na SVAKU rutu pojedinačno, tačno onako kako `requirePermission(...)` već ide po ruti u tim istim fajlovima — nije potrebno deliti fajl na više manjih, dovoljno je dodati jedan middleware pored postojećeg na istoj liniji.

**`src/middlewares/feature.middleware.js`** — `requireModule("shop")`; ako modul nije uključen, vraća čist **404** (ne 403 — za posetioca, isključen modul jednostavno ne postoji na ovom deployment-u, isto kao ruta koja nikad nije ni postojala).

**`src/config/locals.config.js`** — `res.locals.features` dostupan u SVAKOM EJS template-u globalno (`<% if (features.shop) { %>...<% } %>`), za sakrivanje navigacije/sekcija.

## Šta JE gejtovano danas

**Navigacija i sadržaj** (`src/views/includes/navigation.ejs`, `home.ejs`):
- Javni nav — linkovi ka Uslugama/Paketima (booking), Prodavnici (shop), Blogu (blog), Partnerskom programu (partners) i "Naš tim" (team) se sakrivaju
- Dugme "Zakažite termin" → booking; ikonica korpe → shop
- Account dropdown (desktop i mobilni) — "Moji termini" → booking; "Moje porudžbine"/"Moje adrese"/"Korpa" → shop
- Admin bočni meni — data-driven (`adminNavGroups`), svaka stavka ima opciono `feature` polje; stavka bez njega je uvek vidljiva (opšti sadržaj — role, kategorije/tagovi, korisnici, newsletter, itd.). Prazna grupa (npr. "Zakazivanje" kad je booking isključen) se ne prikazuje uopšte. "Isplate" je vidljivo čim postoji bar jedna od (zaposleni, partneri), pošto pokriva proviziju za oboje
- Početna strana (`index.service.js`'s `getLandingPageData()`) — za isključen modul se **ni ne šalje upit ka bazi** (ne samo sakrije rezultat); `home.ejs` već proverava `data.X.length > 0` po sekciji, pa prazan rezultat automatski uklanja tu sekciju bez ijedne izmene template-a
- Footer (`footer.ejs`) — isti moduli-specifični linkovi sakriveni kao u header nav-u
- Sitemap (`sitemap.service.js`) — i statični unosi za landing stranice (`/usluge`, `/prodavnica`, `/blog`) i pojedinačni unosi (usluge/proizvodi/postovi, plus njihove kategorije/tagovi) se preskaču za isključen modul — ovo pokriva i klijenta koji je ranije imao uključen modul: stari zapisi u bazi ne ostavljaju mrtve, 404 unose u sitemap-u
- `llms.txt` (`llms-txt.service.js`) — ista logika kao sitemap; cela "Prodavnica" sekcija (ne samo njene stavke) se preskače kad je `shop` isključen, umesto da ostane prazan naslov sa mrtvim linkom

Web strana (`web.routes.js`), na nivou mount-a — svaki router je jedna nadležnost:
- `/blog` → `blog`
- `/usluge`, `/paketi`, `/zakazivanje`, `/moj-nalog` → `booking` (`/moj-nalog` posebno i preko `employees`)
- `/prodavnica`, `/korpa` → `shop`
- `/kupon/*` → `coupons`
- `/moj-partner-nalog`, `/partnerski-program` → `partners`
- `/nas-tim` → `team`
- `/klub-zdrav-dorucak` (i preusmerenje sa `/klub`) → `club`

API v1 (`index.routes.js`), na nivou mount-a tamo gde je fajl već jednonadležan:
- `/api/v1/booking` → `booking`
- `/api/v1/employee` → `employees`
- `/api/v1/partner` → `partners`
- `/api/v1/admin/appointments` → `booking`
- `/api/v1/admin/package-purchases` → `booking`
- `/api/v1/admin/orders`, `/api/v1/cart` → `shop`

API v1, **po pojedinačnoj ruti** unutar fajlova koji mešaju module:
- `catalog.routes.js` (javni) — `/services`, `/packages` → `booking`; `/products` → `shop`; `/blog/posts` → `blog`; `/team`, `/team/intro`, `/team/:slug` → `team`; `/business-partners` NIJE gejtovan (saradnici su namerno nezavisni)
- `admin-catalog.routes.js` — usluge/pakete → `booking`, proizvodi → `shop`
- `admin-marketing.routes.js` — postovi → `blog`, kuponi → `coupons`; newsletter/testimonijali/saradnici/kontakt/kampanje NISU gejtovani (opšti marketing sadržaj, ne vezan ni za jedan modul)
- `admin-taxonomy.routes.js` — resursi → `booking`; role/kategorije/tagovi NISU gejtovani (role postoje uvek, kategorije/tagovi su polimorfni preko domena)
- `admin-people.routes.js` — zaposleni → `employees`, partneri → `partners`; eksperti → `team`; korisnici NISU gejtovani
- `admin-uploads.routes.js` — gejtovano po `:type` iz URL-a: `services`/`packages` → `booking`, `products` → `shop`, `posts` → `blog`, `partners` → `partners`; ostali tipovi NISU gejtovani

## Nova klijentska instanca (npr. samo prodavnica + blog): `WHITE_LABEL=true`

Za novog klijenta (recimo `ENABLED_MODULES=shop,blog`) u `.env` se pored modula postavlja i:

```
WHITE_LABEL=true
SITE_NAME="Naziv firme"
BASE_URL=https://domen-klijenta.rs
SUPPORT_EMAIL=info@domen-klijenta.rs
```

Šta `WHITE_LABEL=true` menja:
- **Poslovni podaci** (`business.config.js`): umesto Estetik Lab podataka (PIB, matični broj, adresa, telefon, koordinate, društvene mreže, "Beauty Medica") koriste se neutralne prazne vrednosti; admin ih popunjava u *Podešavanja sajta → Podaci o firmi*. Prazna polja se izostavljaju iz Organization JSON-LD-a, footer-a i kontakta.
- **Početni sadržaj** (`config/site-content-seed.js`): kad se `SiteContent` singleton prvi put kreira u bazi, umesto Estetik Lab tekstova upisuje se neutralan sadržaj – hero sa dugmadima ka uključenim modulima, prazni "Zašto mi"/"O nama", FAQ samo za prodavnicu, SEO naslovi sa nazivom firme, a **Politika privatnosti i Uslovi korišćenja** dobijaju sekcije samo za uključene module (booking/shop). Važi samo za PRVO kreiranje; postojeća baza se ne dira.
- Estetik Lab instanca (bez `WHITE_LABEL`) ostaje potpuno nepromenjena.

> **Pravni tekstovi su polazna tačka, ne pravni savet.** U sekcijama koje pominju i uključen i isključen modul mogu ostati pominjanja termina/paketa – prekontrolišite ih u *Tekstovi sajta* i dajte ih pravniku pre puštanja u rad.

Dodatno ponašanje po modulima (pored ruta iz spiska iznad):
- **Cron**: podsetnici za termine, digest za zaposlene i SrediMe sync rade samo uz `booking`/`employees`; podsetnici korpe i čišćenje privremenih porudžbina samo uz `shop`; objava zakazanih postova samo uz `blog`; provizije uz `shop` ili `booking`.
- **API**: `/list-intro/:page` i `/page-seo/:page` za `services`/`packages`/`products`/`blog`/`partnership` vraćaju 404 kad je modul isključen; `/partnership-program` traži `partners`; `/business-info` vraća `moduli` i `slogan` da frontend zna šta da prikaže.
- **Hero početne**: linkovi ka isključenom modulu (`/usluge`, `/paketi`, `/prodavnica`, `/blog`) automatski se zamenjuju prvim dostupnim ciljem (`getHomeHero`).
- **Admin**: kartice *Tekstovi sajta* za isključene module (uvod usluga/paketa/prodavnice/bloga, partnerski program) i grupe u *Podešavanjima sajta* (politika zakazivanja, provizija, dostava, neradni dani) se ne prikazuju; dashboard prikazuje samo pločice uključenih modula.
- **Nalog korisnika** (`/nalog/termini`, `/nalog/porudzbine`, `/nalog/adrese`) – rute i tabovi prate module.
- **Angular**: `SiteInfo` servis učitava `/business-info` pre prvog rendera; header, footer, početna i admin meni prate module, a rute imaju `moduleGuard` (`canMatch`) koji vraća na početnu.
- Ime brenda u `<title>`, footer-u, mejlovima (`EMAIL_FROM_NAME`/`EMAIL_FROM` default), PDF fakturama/izveštajima i SEO builderima dolazi iz `BUSINESS` (nema više hardkodiranog "Estetik Lab").

- **Poslovni izveštaji** (admin stranica, mejl, PDF, Angular pregled) prikazuju samo sekcije uključenih modula (zakazivanja/paketi → booking, prodavnica → shop, provizije → employees/partners, kuponi → coupons). SEO forma u adminu nudi samo stranice uključenih modula.

**Šta i dalje ostaje po klijentu (nije kod):** `environment.ts` u frontendu (`apiUrl`), `index.html` `<title>`, favicon/logo/`default-og.webp`, Telegram/SMTP/Google promenljive, i lokalno pravni tekstovi.

## Šta nije gejtovano, i SEO/robots provera

**Admin bočni meni** — već gejtovano, videti iznad.

**Strukturirani podaci / SEO metapodaci** — pregledano i usklađeno sa modulima. Podaci o firmi koji se ubacuju na svaku stranicu (`organization.builder.js`) biraju tip prema uključenim modulima (`HealthAndBeautyBusiness` uz zakazivanje, `Store` samo uz prodavnicu, inače `Organization`) i ne objavljuju radno vreme bez zakazivanja. Blokovi sa cenama (`Offer`, `Product`) nastaju tek na stranicama usluga, paketa i proizvoda, a one za isključen modul vraćaju 404, pa ne postoje. Detalji su u `18-marketing-seo-blog-newsletter.md`.

**robots.txt** — svestan modula (`buildRobotsTxt` u `seo.controller.js`, pokriven testom `test/unit/controllers/robots.test.js`): pravilo `Disallow: /zakazivanje` postoji samo kad je zakazivanje uključeno, jer na instanci bez njega ta putanja ne postoji i nema šta da se zabranjuje. Ostala pravila (`/admin`, `/nalog`, `/moj-nalog`, `/newsletter/odjava`) važe uvek.

**Šta bi još vredelo (nije posao koji nedostaje, nego provera):** povremeno proveriti ključne stranice spoljnim alatom za strukturirane podatke posle većih izmena.

## Modul `club` (članstvo)

Četvrti modul, **isključen dok se ne navede**: `ENABLED_MODULES=blog,shop,booking,club`. Posle uključivanja pokrenuti `node src/database/seeds/run-roles-seed.js` (dodaje role „club member“ i „club trainer“ i tri dozvole), a zatim se ponovo prijaviti.

Prva faza: planovi članstva (`/admin/klub/planovi`), članske kartice, uplate i dolasci (`/admin/klub`), stranica člana (`/nalog/klub`) i domen `club` u kategorijama i tagovima. Podaci o merenjima se ne čuvaju.

Druga faza: događaji (`/admin/klub/dogadjaji`, redovni troše dolazak, posebni imaju svoju cenu), termini sa ponavljanjem po nedeljama i evidencijom ko je došao (`/admin/klub/termini`), javna strana `/klub-zdrav-dorucak` (`/klub` preusmerava na nju), prijave članova i gostiju, mejl potvrda, podsetnik dan ranije i obaveštenje o otkazivanju. Tekstovi i blokovi javne strane menjaju se u adminu (Tekstovi sajta → Strana kluba), a SEO naslov i opis u „SEO stranica“; obe stavke postoje samo kad je modul uključen. Javni naziv je u `src/config/club.config.js`.


Strana trenera za termine i sve ostalo o klubu opisani su u `23-klub-clanstvo.md`.

# Estetik Lab: uputstvo za AI agente

Platforma za wellness studio: zakazivanje, paketi, prodavnica, klub, partnerski program, blog i marketing.
Node.js (ESM) · Express 5 · MongoDB / Mongoose 9 · EJS · Bootstrap 5. U produkciji je (beautymedica.rs), sa pravim klijentima i novcem.
Projekat vodi jedan developer. Moduli postoje zbog poslovnih zahteva: ne predlaži njihovo uklanjanje niti prepisivanje arhitekture.

## Komunikacija
- Odgovaraj na srpskom, latinicom, jednostavno i konkretno. Stručan termin objasni kad ga prvi put pomeneš.
- Reci šta je urađeno, šta je provereno i šta nije. Ako test padne, reci to i pokaži grešku.
- Ako zahtev dira poslovno pravilo koje nije jasno zapisano, pitaj pre izmene. Dokumentacija opisuje kako sistem radi, a vlasnik odlučuje kako treba da radi.

## Zabranjeno bez izričite dozvole
1. **`.env` se ne otvara, ne čita, ne kopira i ne učitava.** Dozvoljeni su `.env.test` i `.env.example`.
   - `src/app.js`, `src/server.js`, `src/utils/crypto.util.js` i skripte same rade `import "dotenv/config"`. Zato svako pokretanje koda mora imati `DOTENV_CONFIG_PATH=.env.test` (u Claude Code sesiji to postavlja `.claude/settings.json`).
   - Ne radi rekurzivnu pretragu iz korena (`grep -r x .`). Koristi `git grep` ili navedi foldere: `src test docs scripts`.
   - Zaštita `.claude/hooks/protect-env.mjs` blokira i komandu koja `.env` samo pominje u tekstu. Takav tekst upiši alatom za fajlove. Zaštitu ne menjaj i ne isključuj.
2. **Commit, push, merge i promena grane** samo kad vlasnik to zatraži. Odobrenje važi za tu jednu radnju.
3. **Produkcija**: ništa sa `NODE_ENV=production`, bez seed skripti, migracija, bekapa, `ssh` i `pm2`. Skriptu napiši i objasni, a pokreće je vlasnik.
4. **Novi paketi, CI, prelazak na TypeScript**: predloži, ne uvodi. Testove pre pusha pokreće vlasnik; CI za sada ne želi.
5. Ne slabi i ne briši test da bi prošao. Ako je očekivanje zastarelo zbog tražene promene, izmeni ga i reci to.

## Komande
```bash
bash .claude/skills/provera/run.sh brzo   # linter + tipovi + unit + integracioni (oko 3 min)
bash .claude/skills/provera/run.sh sve    # isto + E2E u pregledaču (oko 6 min)
npm test                                  # unit + integracioni, jedan proces

# jedan fajl
NODE_ENV=test DOTENV_CONFIG_PATH=.env.test node --env-file=.env.test --test test/unit/services/tag.service.test.js

npm run lint           # linter; lint:fix sam ispravlja sitnice
npm run typecheck      # provera tipova, pada samo na nove primedbe

npm run build:css      # posle izmene .scss/.css
npm run build:icons    # posle dodavanja nove Bootstrap ikonice
```

## Arhitektura
```
ruta → validator → kontroler → servis → repozitorijum → model
kontroler → presenter / maper → EJS ili JSON
servis → događaj → listener (mejl, Telegram, provizija, kalendar)
```
| Sloj | Posao | Ne sme |
|---|---|---|
| `routes/web`, `routes/api/v1` | putanja, dozvole, validator | logiku |
| `middlewares/validators` | proverava ulaz, puni `req.validationErrors` | poslovna pravila |
| `controllers` | čita zahtev, zove servis, audit log, odgovor | upite nad bazom, poslovna pravila |
| `services` | poslovna pravila, transakcije, događaji | `req`/`res`, HTML strana |
| `repositories` | Mongoose upiti, prima `{ session }` | poslovne odluke |
| `mappers` | dokument → oblik za prikaz (srpski ključevi: `korisnik`, `termin`, `naziv`) | upite |
| `presenters` | podaci za EJS liste, forme i detalje | upite |
| `events/listeners` | sporedni efekti posle uspešnog upisa | da obore glavnu radnju |
| `jobs` | zakazani poslovi | logiku, ona je u servisu |

- **Sajt i API su dva ulaza u isti servis.** Kad menjaš kontroler u `controllers/web`, proveri par u `controllers/api/v1`, i obrnuto.
- **Moduli** `blog`, `shop`, `booking`, `club` pale se u `src/config/features.config.js`. Nova ruta, stavka menija ili cron to mora da poštuje (`requireModule`).
- **Dozvole:** `PERMISSION` iz `src/models/role.model.js` + `requirePermission(...)`. Svaka nova admin ruta mora da ima dozvolu.
- **Listeneri se učitavaju u `src/server.js`**, ne u `src/app.js`.
- Imena fajlova: `coupon.service.js`, `coupon.repository.js`, `coupon.filter.js`. Kod je na engleskom, poruke korisniku na srpskom.

## Obavezni obrasci
- **Greške:** `badRequest`, `notFound`, `forbidden`, `conflict`, `validationError` iz `src/utils/error.util.js`. Ne `throw new Error` za očekivane slučajeve.
- **Novac:** računanje kroz `roundMoney`, prikaz kroz `formatMoney`. Ne upisuj „RSD“ ručno.
- **Vreme:** u bazi je UTC, salon radi u `Europe/Belgrade`. Unos iz forme ide kroz `zonedInputToUtcDate`, krajnji datum kroz `endOfDayFromDateInput`, dan kroz `getZonedDateKey`. Nikad `new Date(tekstIzForme)`.
- **Pretraga:** korisnički tekst u `$regex` ide kroz `escapeRegex`.
- **HTML:** u EJS-u `<%= %>`; `<%- %>` samo za već očišćen sadržaj. Van EJS-a `escapeHtml`, `safeHref`, `jsonForScript`.
- **Transakcije:** upisi koji zavise jedan od drugog idu u `withTransaction`, a `session` se prosleđuje svakom pozivu. Funkcija unutra može da se izvrši više puta: nizove i nove dokumente pravi unutar nje, a događaj emituj tek posle.
- **Promena statusa:** uslovni upis (`expectedStatus`), da dupli klik ne izvrši radnju dvaput.
- **Admin izmene** upisuju se u audit log (`auditLogService.recordAuditLog`).

## Linter i tipovi
- **Linter** (`eslint.config.js`) mora da bude bez primedbi. Čuva i slojeve: kontroler ne uvozi repozitorijum, valuta se ne upisuje ručno.
- **Tipovi** (`scripts/check-types.mjs`): kod ostaje običan JavaScript. Zatečene primedbe su u `types-baseline.json`, a svaka nova obara proveru.
- Primedbu ispravi u kodu ili dodaj JSDoc opis (`@param`, `@returns`). Ne gasi pravilo, ne koristi `@ts-ignore` i ne dodaj novu primedbu u spisak. `npm run typecheck -- --update` je samo za skraćivanje spiska kad se zatečena primedba reši.
- Nova funkcija koja računa novac ili vreme dobija JSDoc opis tipova.

## Infrastruktura i njeni limiti
Cloudflare Free → nginx → PM2 (**jedna instanca, fork**) → MongoDB Atlas Free (M0). Bekap baze ide svake noći šifrovano na Google Drive, a vraćanje je probano (`docs/sr/17-bekapi.md`).

| Limit (provereno 28.12.2026) | Posledica za kod |
|---|---|
| Atlas: 0,5 GB ukupno, sa indeksima | Nova kolekcija koja stalno raste mora da ima rok trajanja (TTL) ili čišćenje. Slike i video nikad u bazu. Indeks samo uz upit koji ga koristi. |
| Atlas: 100 operacija/s za ceo sajt | Bez upita u petlji: koristi `$in`, `populate`, agregaciju. Javne podatke keširaj (`src/utils/ttl-cache.util.js`). Cron radi u manjim grupama. |
| Atlas: sortiranje do 32 MB, `allowDiskUse` se ignoriše | Sortiraj po indeksu, filtriraj pre sortiranja, uvek straniči. |
| Atlas: bez `$where` i map-reduce, najviše 50 koraka u agregaciji | Koristi agregacioni pipeline umerene dužine. |
| Atlas: 500 konekcija; po 10 GB ulaza i izlaza za 7 dana | Iz baze čitaj samo potrebna polja. |
| Cloudflare: zahtev do 100 MB, jedno pravilo za ograničenje broja zahteva | Glavna zaštita je u aplikaciji: javna ruta koja upisuje mora da ima limiter iz `src/middlewares/rate-limiter.middleware.js`. |

Keš je u memoriji procesa, pa je ispravan samo dok radi jedna instanca.

## Način rada
1. Pročitaj odgovarajući fajl iz `docs/sr/` (spisak: `docs/sr/00-INDEX.md`) i postojeće testove za tu oblast.
2. Za grešku prvo napiši test koji pada, pa ispravku.
3. Menjaj samo ono što zadatak traži. Drugu grešku koju usput nađeš prijavi, ne ispravljaj je bez pitanja.
4. Pokreni testove za izmenjene fajlove, a na kraju `/provera`. Kad diraš porudžbine, termine, isplate ili prijavu: `/provera sve`.
5. Ako se promenilo ponašanje, ažuriraj `docs/sr/` **i** `docs/en/`; za poslovna pravila i `POSLOVNA-LOGIKA.md` i `BUSINESS-LOGIC.md`.
6. Izmene novca, dozvola, prijave i zakazivanja posebno istakni u izveštaju, da ih vlasnik lično pregleda.

## Poznata ograničenja (ne ispravljaj usput)
- `multipart` zahtevi preskaču opštu CSRF proveru (`src/config/csrf.config.js`).
- `resendVerificationEmail` upisuje pogrešan token i nema rutu.
- Dodela drugog terapeuta ne proverava odsustvo, aktivnost i da li radi tu uslugu.

Detaljnija pravila po oblastima su u `.claude/rules/`: `poslovna-pravila.md`, `testovi.md`, `prikaz-i-mejlovi.md`.

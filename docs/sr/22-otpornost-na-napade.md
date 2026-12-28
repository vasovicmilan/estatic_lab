# 22. Otpornost na botnet napade i nepotrebne sesije

Nastalo posle incidenta 25.11.2026 (sajt nedostupan oko 5 h). Cloudflare je zaustavio 96,5% napada, ali je ostatak išao pravo na aplikaciju koja je za svaki zahtev pravila sesiju u MongoDB-u. Ovo je spisak onoga što je u kodu promenjeno i kako to proveriti.

## Šta je promenjeno

| Izmena | Gde | Efekat |
|---|---|---|
| `req.flash(tip)` pri čitanju ne piše u sesiju | `middlewares/flash.middleware.js` | čitanje poruka više ne pravi sesiju |
| CSRF token se pravi tek kad se ispiše | `config/csrf.config.js` (`lazyToken`) | anonimna poseta bez forme ne upisuje sesiju |
| Meta tag, newsletter forma u podnožju i forma za utiske (početna, usluge, paketi, artikli) koriste `csrfTokenSoft` | `views/includes/head.ejs`, `footer.ejs`, `includes/components/testimonial-form.ejs` | prazno za anonimnog posetioca; pravi token samo za prijavljene ili ako sesija već ima token |
| `GET /csrf-token` | `config/csrf.config.js`, `routes/web/web.routes.js` | JavaScript traži token tek pri slanju forme ili AJAX zahteva (`public/js/main.js`) |
| Globalni rate limiter ide odmah posle statike | `app.js` | zahtev koji će biti odbijen ne košta sesiju, bazu ni red u logu |
| Odgovor 429 je običan tekst, a u log ide jedan zbirni red u minuti | `middlewares/rate-limiter.middleware.js` (`globalLimitExceeded`) | nema renderovanja stranice greške i nema reda u logu po zahtevu |
| `sitemap.xml` i `llms.txt` se keširaju 10 minuta | `controllers/web/seo.controller.js` | jedan upit u bazu na 10 minuta umesto desetak po zahtevu |
| Limit tela zahteva 100 KB, a 5 MB samo za `/admin` i `/api` | `app.js` | javne rute ne mogu da zauzmu megabajte po zahtevu; preveliko telo dobija 413 |

## Limiteri: šta se broji

Pravi statički fajlovi ne stižu do limitera, jer je `express.static` montiran pre njega i sam odgovara. Zato limiter **nema izuzetke po ekstenziji ni po prefiksu**: takvi izuzeci bi puštali svaki nepostojeći „fajl“ (npr. `/blog/x.txt`), sve pod `/api/` van `/api/v1` i `/api/v1/...x.json` do ruta, sesije i baze bez ikakvog limita.

| Zahtev | Limit (po minutu, po IP adresi) |
|---|---|
| Pravi statički fajl | ne broji se |
| `GET`/`HEAD` video i poster iz `/uputstva` (tačno ta dva oblika adrese) | `RATE_LIMIT_MEDIA_MAX`, 600, zaseban brojač |
| `/api/v1/...` | `apiLimiter`, `RATE_LIMIT_API_MAX`, 120 |
| Sve ostalo, uključujući nepostojeće putanje i ostatak `/api/` | `globalLimiter`, `RATE_LIMIT_GLOBAL_MAX`, 100 |
| Slanje porudžbine (`POST /korpa/naplata`, `POST /api/v1/orders/checkout`) | `checkoutLimiter`, `RATE_LIMIT_CHECKOUT_MAX`, 5; svaka porudžbina rezerviše zalihe. Proverava se i skriveno polje protiv botova |
| `/admin` | pored opšteg i `adminLimiter`, `RATE_LIMIT_ADMIN_MAX`, 300 |

Posledica: i slika koja nedostaje (404) troši kvotu posetioca, pa polomljene linkove ka slikama treba popraviti.

Stranice koje stvarno prikazuju formu (prijava, registracija, kontakt, zakazivanje, korpa, admin) i dalje ispisuju token u samoj formi, pa i dalje prave sesiju. To je namerno: tu je forma svrha posete, a limiter ih štiti pre sesije.

## Kako proveriti posle deploy-a

1. Broj sesija pre i posle: `db.sessions.countDocuments()`. Otvori sajt iz privatnog prozora više puta; broj ne sme da raste.
2. U pregledaču: privatni prozor, početna strana, prijava na newsletter iz podnožja mora da prođe (JavaScript dovuče token pri slanju).
3. Kupon na zakazivanju/korpi: primena i uklanjanje moraju da rade (koriste isti token).
4. `curl -I https://beautymedica.rs/sitemap.xml` mora da vrati `Cache-Control: public, max-age=600`.

## Nije u kodu, a ostaje na serveru

- Otkrivanje uzroka pada memorije: pokreni aplikaciju sa `--max-old-space-size=1024 --heapsnapshot-near-heap-limit=1` (pm2: `--node-args`), pa posle sledećeg pada analiziraj snimak u Chrome DevTools (Memory).
- `pm2 start ... --max-memory-restart 1G`, da proces sam krene ispočetka pre nego što se uguši.
- Spoljni monitor na `/health`. Ako Cloudflare pravilo izaziva posetioce van regiona, treba mu izuzetak za `/health` (i obavezno `and not cf.client.bot`, videti `DEPLOYMENT.md`).
- Rate limiter je u memoriji procesa: svaki restart ga briše, a u klaster režimu svaki proces bi imao svoj brojač. Zato aplikacija radi kao **jedna instanca u fork režimu** (videti `DEPLOYMENT.md`).

## CSP bez `unsafe-inline` u `script-src` i `style-src`

Inline skripte, inline rukovaoci događaja (`onclick`, `onchange`, `onsubmit`, `onload`) i inline stilovi uklonjeni su iz svih šablona (osim e-poruka, gde ih klijenti e-pošte traže). Zato `script-src` i `style-src` u `config/helmet.config.js` više ne sadrže `'unsafe-inline'`: čak i kad bi neki unos ubacio `<script>`, `onerror=` ili `style=`, pregledač ga ne izvršava.

| Ranije | Sada |
|---|---|
| `onchange="this.form.submit()"` | atribut `data-auto-submit` (rukuje `main.js`) |
| `onsubmit="return confirm(...)"` | `data-confirm="..."` (zajednički modal, `main.js`) |
| `onclick` za kopiranje tokena | `data-copy-target`, `data-select-on-click` |
| inline skript za otkrivanje pri skrolu, simbol valute, `onload` za fontove | `public/js/head-init.js` (`data-currency` na `<html>`, `data-async-style` na `<link>`) |
| podaci za ručno zakazivanje i ručnu porudžbinu u inline skriptu | `<script type="application/json">` blok (ne izvršava se) |
| `style="..."` | klase iz `public/css/utilities.css` (npr. `mxw-240`, Bootstrap `border-0`), uslovno skrivanje klasom `d-none`, širina trake kroz `data-width` |
| `style="..."` u HTML-u koji sastavljaju prezenteri i skripte | iste klase, a boja iz podataka (tačkica varijacije) postavlja se preko `element.style.background`, što CSP dozvoljava |
| `<style>` koji je skripta ubacivala kao rezervni CSS za korake forme | uklonjeno; pravila su u `public/css/styles.css` i ulaze u `app.min.css` (`npm run build:css`) |

Pravilo čuva test `test/unit/views/no-inline-code.test.js` (pada ako se vrati inline skript, `on*` atribut, `<style>` ili `style=`, i u šablonima i u prezenterima i skriptama u `public/js`), a podešavanje CSP-a test `test/unit/config/helmet-csp.test.js`.

Ako se na produkciji pokaže da je negde ostao inline skript (u konzoli pregledača piše da je blokiran), `CSP_ALLOW_INLINE_SCRIPTS=true` u `.env` i restart privremeno vraćaju staro ponašanje, bez novog deploy-a.

Isti prekidač postoji za stilove: `CSP_ALLOW_INLINE_STYLES=true`. Stilove koje biblioteke (Bootstrap, pregledač slika) postavljaju iz JavaScript-a preko `element.style` CSP ne blokira, pa ne smetaju. Bootstrap i fontovi dolaze iz `style-src` izvora (`'self'`, `cdn.jsdelivr.net`, `fonts.googleapis.com`). E-poruke i sadržaj kampanja zadržavaju inline stilove jer ih klijenti e-pošte traže.

## Pravila za lozinku

Pri kreiranju i promeni lozinke (registracija, reset, preuzimanje naloga, promena u podešavanjima, prvo postavljanje preko API-ja) važi:

| Pravilo | Vrednost |
|---|---|
| Najmanja dužina | 10 karaktera |
| Sadržaj | bar jedno malo slovo, jedno veliko slovo i jedan broj (računaju se i č, ć, š, đ, ž i ćirilica) |
| Najveća dužina | 72 bajta (bcrypt odseca sve posle toga, pa se duže lozinke odbijaju) |

Poruka greške navodi **sva** pravila koja lozinka krši (npr. „Lozinka mora imati najmanje 10 karaktera i bar jedan broj“), a forma uz polje uvek prikazuje spisak uslova koji se označava dok korisnik kuca (`data-password-rules`, `public/js/main.js`).

- Jedino mesto za pravila je `src/utils/password-policy.util.js` (`PASSWORD_MIN_LENGTH`, `getPasswordProblem`). Menjaju se tu, a koriste ih validatori (`auth.validator.js`), servis (`user.service.js`) i šabloni (`passwordPolicy` u `config/view-engine.config.js`).
- **Prijava ne proverava pravila**: nalozi sa starijim, slabijim lozinkama i dalje mogu da se prijave. Pravila važe tek kad korisnik postavlja novu lozinku. Postojeće lozinke se ne resetuju na silu.
- Isti validator koristi i JSON API (`/api/v1/auth/register`, `reset-password`, `/me/password`, `/me/set-password`), pa je poruka ista.
- Testovi: `test/unit/utils/password-policy.util.test.js` i `test/unit/validators/password-policy.validator.test.js`.
- Posebni znak nije obavezan (on dodaje manje od dužine i otežava kucanje na telefonu). Ako se kasnije traži, dodaje se jedan red u `getPasswordProblem` i jedna stavka u `views/includes/components/password-rules.ejs`.

## Dvostepena provera za administratore (TOTP)

Svaki nalog sa dozvolom `access_admin_panel` posle lozinke (ili Google prijave) unosi i šestocifreni kod iz aplikacije za autentifikaciju (Google Authenticator, Microsoft Authenticator, Authy, 1Password...). Pravilo prati **rolu u trenutku prijave**, a ne način na koji je nalog postao admin, pa isto važi za prvi nalog iz prazne baze i za naloge koje je admin kasnije unapredio.

| Situacija | Šta se dešava |
|---|---|
| Admin bez uključene provere | Posle lozinke dobija stranicu sa QR kodom, skenira ga i unosi prvi kod. Tek tada je prijavljen i vidi kodove za oporavak (jednom). |
| Admin sa uključenom proverom | Posle lozinke ili Google prijave unosi kod iz aplikacije. Do tada sesija nije prijavljena. |
| Nalog unapređen u admina dok je prijavljen (ili sesija starija od uvođenja 2FA) | Prvi zahtev ka `/admin` ga šalje na isti korak (`adminMiddleware`), pa se vraća na traženu stranicu. |
| Običan korisnik, zaposleni, partner | Bez promene. |

- **Google prijava se ne računa kao drugi faktor** (ne može se proveriti sa naše strane), pa admin i posle nje unosi kod.
- **Čuvanje:** tajna je šifrovana (AES, isti ključ kao ostala osetljiva polja), kodovi za oporavak (8, jednokratni) čuvaju se samo kao SHA-256 heš. Jedan TOTP kod važi samo jednom (upisuje se poslednji iskorišćeni korak, atomično), a tolerancija je ±1 korak (30 s).
- **Pogađanje koda:** 5 pogrešnih kodova poništava izazov (nova lozinka), 5 pogrešnih po nalogu zaključava proveru 15 minuta (brojač i vreme zaključavanja su u bazi, u `user.twoFactor`, pa ih restart ne briše; reset 2FA ih takođe briše), uz ograničenje po IP adresi (`twoFactorLimiter`, 10 pokušaja u 15 min).
- **Izgubljen telefon:** korisnik unosi kod za oporavak (na `/nalog/2fa` pravi nove). Ako nema ni njih, drugi admin klikne „Resetuj dvostepenu proveru“ u detaljima korisnika (briše tajnu i kodove, odjavljuje ga sa svih uređaja; sebi ne može). Ako je jedini admin: `npm run admin:reset-2fa -- email@primer.rs` na serveru.
- **API:** `POST /api/v1/auth/login` za admina vraća `twoFactorRequired` i `challengeToken` (važi 5 minuta, ne daje nikakav pristup), a token tek `POST /api/v1/auth/2fa/verify` sa `challengeToken` i `code`. Admin koji nema uključenu proveru dobija 403: prvo je uključuje prijavom na sajt. API tokeni za admin API (`elk_...`) prave se u panelu, pa su iza iste provere.
- **Isključivanje:** `ADMIN_2FA_REQUIRED=false` (samo razvoj i testovi; `.env.test` ga već ima). Podrazumevano je uključeno.
- **Revizija:** `TWO_FACTOR_ENABLED`, `TWO_FACTOR_CODES_REGENERATED`, `TWO_FACTOR_RESET`, a neuspeli kodovi se beleže kao `LOGIN_FAILED`.
- Kod: `services/two-factor.service.js`, `utils/totp.util.js` (TOTP po RFC 6238, bez spoljnog paketa, proveren RFC test vektorima), `controllers/web/auth/two-factor.controller.js`, `views/auth/two-factor*.ejs`.
- Napomena: JWT tokeni izdati pre uvođenja provere važe najviše dan (njihov rok), pa treba sačekati taj period ili podići `tokenValidAfter` svim adminima.

## SrediMe ICS adresa (zaštita od SSRF-a)

ICS adresu upisuje admin, a server je preuzima u pozadini na svakih 15 minuta. Bez provere bi mogla da pokaže na lokalnu mrežu (npr. `http://127.0.0.1:3000`) ili adresu sa metapodacima servera, pa je zaštita u tri sloja (`utils/ics-url.util.js`):

1. **Oblik i domen** (pri upisu u formu i pri svakom preuzimanju): samo `https`, bez korisničkog imena, bez IP adrese i bez posebnog porta, a domen mora biti na listi `SREDIME_ICS_ALLOWED_HOSTS` (podrazumevano `sredime.rs,sredime.com`; važe i poddomeni, ne i slični nazivi poput `evilsredime.rs`).
2. **Razrešena adresa:** domen se pre zahteva razrešava, a ako bilo koja adresa je loopback, privatna, link-local (`169.254.x.x`), CGNAT, multicast ili IPv6 ekvivalent, zahtev se ne šalje.
3. **Preusmeravanja** se ne prate automatski: svaki korak (najviše 3) prolazi kroz proveru 1 i 2. Odgovor je ograničen na 5 MB, a vreme na 15 s.

Posledica: već upisana adresa sa drugog domena prestaje da se sinhronizuje (greška se beleži u logu, termini ostaju kako jesu) dok se domen ne doda u `SREDIME_ICS_ALLOWED_HOSTS` ili adresa ne promeni. Preostali, mali rizik je DNS rebinding između provere i zahteva; domeni su ionako ograničeni na SrediMe.


# 23. Klub i članstvo (modul `club`)

Javni naziv je **Klub Zdrav Doručak** (`src/config/club.config.js`), a u kodu i `.env` modul se zove `club`. Uključuje se sa `ENABLED_MODULES=blog,shop,booking,club`, posle čega se pokreće `node src/database/seeds/run-roles-seed.js`. Dok nije uključen, sve klupske strane vraćaju 404 i stavke se ne vide u menijima.

## Osnovne odluke

- **Ne čuvaju se zdravstveni podaci ni rezultati merenja.** Merenje je obična usluga; klub pamti samo ko je platio, ko je došao i ko se prijavio.
- **Dolazak se skida tek kad se evidentira dolazak**, ne pri prijavi na termin.
- **Na uplatu članstva nema partnerske provizije.**
- **Podaci osobe se ne kopiraju na karticu** - ime, prezime, mejl i telefon čitaju se iz naloga. Izuzetak je prijava na termin, jer gost nema nalog.
- **Gost bez naloga** može na javne događaje (ime, mejl, telefon i pristanak).

## Role i dozvole

| Rola | Prioritet | Dozvole u klubu |
|---|---|---|
| `club member` (član) | 42 | `access_club` |
| `club trainer` (trener) | 45 | `access_club`, `manage_club_schedule` |
| `employee` | 50 | `access_club`, `manage_club_schedule` |
| `admin` | 100 | sve, uključujući `manage_club` |

Pravljenje kartice podiže rolu na `club member` samo ako je trenutna niža; nalozima sa pristupom admin panelu rola se ne menja. Kada se rola promeni, korisnik se ponovo prijavljuje. Rolu trenera dodeljuje administrator.

## Planovi, kartice, uplate i dolasci

- **Plan**: naziv, cena, broj dolazaka, rok u danima (prazno = bez roka), opis koji vide članovi. Plan po kom postoje uplate ne briše se, samo se isključuje.
- **Kartica**: jedna po korisniku, status aktivna ili pauzirana. Pri pravljenju je obavezno **ko je doveo** člana.
- **Uplata**: kopija naziva plana i broja dolazaka u trenutku uplate. Iznos i način mogu da se isprave; uplata sa koje nije skinut nijedan dolazak može da se poništi.
- **Dolazak**: skida se iz uplate koja prva ističe. Drugi unos u roku od jednog minuta se odbija. Poništen dolazak vraća se na karticu.

## Događaji, termini i prijave

- **Događaj** je `redovni` (troši dolazak sa kartice) ili `poseban` (svoja cena ili besplatan), a vidljivost je javna ili samo za članove.
- **Termin** ima datum, broj mesta i **domaćine** (nalozi sa `manage_club_schedule`). Može da se ponovi do 26 nedelja. Na javnoj strani prikazuju se samo imena domaćina.
- **Prijava** zauzima mesto. Šalje se potvrda sa linkom za otkazivanje, podsetnik dan ranije i obaveštenje ako se termin pomeri ili otkaže.
- Termin sa prijavljenima ne briše se: prvo se otkazuje. Termin sa evidentiranim dolascima ostaje u istoriji.

## Ko šta radi

| Radnja | Član | Trener / zaposleni (`/nalog/klub/...`) | Admin (`/admin/klub`) |
|---|---|---|---|
| Vidi svoju karticu, uplate i dolaske | da | da | da |
| Prijava i otkazivanje prijave | da | da | da |
| Nova kartica (i za gosta) | - | da | da |
| Nova članarina | - | samo svojim članovima, po ceni plana | da, i sa drugim iznosom |
| Ispravka i poništavanje uplate | - | - | da |
| Dodavanje termina | - | samo sebi kao domaćinu, za aktivan događaj | da |
| Evidencija dolaska na terminu | - | samo na svojim terminima | da |
| Otkazivanje i pomeranje termina | - | - | da |
| Brisanje termina | - | svoj prazan termin bez drugih domaćina | da |

**„Moji članovi“** su oni koje je trener doveo ili kojima je otvorio karticu. Kao osobu koja je dovela člana trener bira sebe, nekoga iz tima, partnera ili svog člana. Na terminu trener dodaje samo svoje članove; za ostale je tu administrator. Naplatu posebnih događaja beleži administrator.

## Javna strana i marketing

- `/klub-zdrav-dorucak` (`/klub` preusmerava), strane događaja `/klub-zdrav-dorucak/dogadjaji/:slug`.
- Tekstovi, koraci i pitanja: **Tekstovi sajta → Strana kluba**; naslov i opis za pretragu: **SEO stranica**.
- Na dnu strane do 6 najnovijih objava iz kategorija bloga navedenih u istom formularu.
- Strana i aktivni događaji ulaze u `sitemap.xml`, strana i u `llms.txt`; postoje FAQ i breadcrumb strukturirani podaci.
- Kontakt forma ima temu kluba (šta zanima i željeni termin), newsletter ima interesovanje „klub“, a svaki točak sreće bira koje opcije nudi.
- Kategorije i oznake imaju poseban domen `club`.

## Izveštaji, revizija i brisanje

- U admin analitici postoji deo za klub (uplate, dolasci, nove kartice, prijave). Dnevni i periodični poslovni izveštaji mejlom klub ne obuhvataju.
- Sve izmene iz panela i od strane trenera upisuju se u revizioni log (`CLUB_*`).
- Nalog sa karticom ne može trajno da se obriše. **Anonimizacija** otkazuje buduće prijave, uklanja ime, mejl i telefon sa svih prijava i pauzira karticu; uplate i dolasci ostaju. Videti `14-integritet-podataka-i-brisanje.md`.

## Čega još nema

- JSON API (`/api/v1`) za klub: postoji samo izmena tekstova javne strane (`PUT /api/v1/admin/site-content/klub`).
- Izvoz spiska prijavljenih.

## Gde je u kodu

`services/club.service.js` (planovi, kartice, uplate, dolasci), `services/club-event.service.js` (događaji, termini, prijave), `services/club-privacy.service.js` (anonimizacija), `repositories/club*.js`, `controllers/web/{admin/club,public,user}`, `jobs/club-reminder-jobs.js`.

## Analitika trenera

`/nalog/klub/analitika` (dozvola `manage_club_schedule`): članovi koje je trener doveo ili im otvorio karticu, dolasci i nove kartice po mesecima, članarine za obnovu (2 ili manje dolazaka, ili ističe za 7 dana) i popunjenost i dolaznost na terminima koje vodi. Iznosi uplata se ne prikazuju.

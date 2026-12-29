# Admin Operacije

Ovo je pregled onoga što administrator može da vidi i njime upravlja na platformi. Pojedinačne oblasti su detaljnije pokrivene u sopstvenim fajlovima; ovo je mapa.

**Trajno brisanje** bilo čega u admin delu dozvoljeno je samo roli `admin`, na web panelu i preko API-ja; ostale role deaktiviraju ili arhiviraju (videti `01-korisnici-role-dozvole.md`).

## Upravljanje katalogom

Puna kontrola nad onim što se nudi i prodaje: usluge i njihove varijante, paketi sa više seansi i šta objedinjuju, fizički proizvodi i njihove varijacije, i kategorije i tagovi korišćeni da se sve to organizuje. Sadržajna strana sajta — blog objave i opšti marketinški sadržaj — se upravlja na isti način.

## Upravljanje ljudima

Administratori upravljaju svakim tipom naloga na platformi:

- **Korisnici** — opšti nalozi klijenata, uključujući njihov status i rolu.
- **Zaposleni** — profili osoblja, njihov način naknade, usluge za koje su kvalifikovani, njihovo radno vreme, i (opciono) podešavanje sinhronizacije kalendara opisano u `11-eksterne-integracije.md`.
- **Partneri** — učesnici partnerskog programa i njihov procenat provizije.

Unapređenje korisnika u profil Zaposlenog ili Partnera se obrađuje sa zaštitom opisanom u `01-korisnici-role-dozvole.md`, tako da nikada slučajno ne smanji nečiji postojeći pristup.

## Zakazivanja i porudžbine

Administratori imaju punu vidljivost nad svakim terminom i svakom porudžbinom iz prodavnice, i mogu da pomere bilo koji kroz njegov životni ciklus u ime klijenta ili zaposlenog kada je potrebno — potvrđujući, završavajući, otkazujući, preraspodeljujući drugom zaposlenom, pomerajući na novo vreme, i slično, prateći ista pravila opisana u `02-usluge-zakazivanje-termini.md` i `04-prodavnica-proizvodi-porudzbine.md`.

Administrator takođe može direktno kreirati termin iz admin panela (`/admin/termini/rucno-kreiranje`) umesto da ga klijent sam zakaže — za walk-in klijente, poklone, nagrade, i slične slučajeve. Pri tome se opciono može ručno podesiti cena za taj konkretan termin, umesto cene iz kataloga usluge — pogledajte `02-usluge-zakazivanje-termini.md` za punu mehaniku i razlog zašto je ovo namerno odvojeno od sistema kupona. Trenutno dostupno samo administratoru — zaposleni nemaju pristup `/admin` panelu uopšte (imaju svoj poseban portal), iako je servisni sloj već spreman da podrži i njih ako se to ikad odluči da otvori.

## Kupovine paketa

Pošto se kupovine paketa evidentiraju od strane administratora umesto da ih klijent sam vrši (pogledajte `03-paketi-i-kupovine.md`), ovo je i mesto gde se kupovina paketa zaista kreira — biranjem klijenta, paketa, i opciono primenom koda za popust, sa prikazom konačne cene pre nego što se kupovina finalizuje.

## Marketing alati

Kodovi za popust, kuponi povezani sa referalima, i strana isplata partnerskog programa se svi upravljaju iz admin panela, pored opšteg marketinškog sadržaja poput newsletter-a i preporuka klijenata.

Vaučeri (`/admin/vauceri`): izdavanje plaćenih poklon vaučera sa slanjem emaila, ponovno slanje i otkazivanje; detalji prikazuju preostali iznos i istoriju korišćenja (vidi `05-kuponi-i-popusti.md`).

## Duge forme i strane

- **Forme u koracima:** proizvod, usluga, paket, članak, zaposleni, kupon, saradnik, ekspert, kategorija i ručna porudžbina. Kod novog unosa dugme za čuvanje je na poslednjem koraku, a kod izmene je uvek vidljivo. Ako je neko polje pogrešno, otvara se korak u kom se ono nalazi (kod ručne porudžbine greške su ispisane na vrhu forme).
- **Tekstovi sajta:** svaka sačuvana sekcija ili stavka je sklopljena i vidi se samo njen naslov. Klik na naslov je otvara.
- **Radno vreme zaposlenog:** svaki dan je jedan red sa satnicom, a dugme „Izmeni“ otvara dan.
- **Detalj izveštaja** je podeljen na tabove Prihod i naplata, Termini i paketi, Prodavnica, Provizije i Kuponi i vaučeri, a **analitika bloga** ima tab za svaku celinu. PDF izveštaja i dalje sadrži sve.

## Detalji termina i porudžbine

Status, dugmad za njegovu promenu i iznosi (za naplatu, naplaćeno, preostalo) su uvek vidljivi, na telefonu na vrhu strane. Ostalo je u tabovima **Pregled**, **Uplate** (kod porudžbine **Uplate i vraćanje**) i **Istorija**. Dodela terapeuta i pomeranje termina su na tabu Pregled. Tab za uplate se ne prikazuje kada nema šta da se naplati (npr. termin iz paketa). Posle čuvanja ostaje otvoren isti tab.

## Sadržaj sajta i podešavanja

Iz admin panela (Sadržaj i marketing → Podešavanja sajta, `/admin/sajt`) se menja sve u jednom (singleton) `SiteSettings` dokumentu, bez potrebe za izmenom koda ili redeploy-om:

Strana je podeljena na tabove **Zakazivanje**, **Firma**, **Prodavnica i plaćanje**, **Radno vreme** i **Neradni dani**. Prva tri taba su jedna forma i jedno dugme čuva sva tri; radno vreme i neradni dani se čuvaju zasebno. Posle čuvanja ostaje otvoren isti tab, a ako u drugoj formi postoje nesačuvane izmene, pregledač upozorava pre nego što se izgube.

**Podaci o firmi** (naziv, pravni naziv, kontakt email, email za obaveštenja administratoru, telefon, PIB, matični broj, adresa, geo koordinate, društvene mreže) i **Dostava i provizije** (fiksna cena dostave, rok posle dostave kada se porudžbina sama završava) se takođe menjaju ovde i važe odmah, bez restarta. Prioritet: vrednosti iz admin panela > env (`SITE_NAME`, `SUPPORT_EMAIL`, `ADMIN_EMAIL`, `DEFAULT_SHIPPING_PRICE`, `ORDER_COMMISSION_GRACE_PERIOD_DAYS`) > podrazumevane vrednosti u kodu (`business.config.js`). API: `PUT /admin/site-settings` prihvata polja `businessName`, `businessLegalName`, `businessEmail`, `businessAdminEmail`, `businessPhone`, `businessTaxId`, `businessRegistrationNumber`, `businessStreetAddress`, `businessAddressLocality`, `businessPostalCode`, `businessAddressCountry`, `businessLatitude`, `businessLongitude`, `businessSameAs` (niz linkova), `defaultShippingPrice`, `orderCommissionGraceDays`.

- **Hero slika** — naslovna slika početne strane. Ako nikad nije ručno postavljena, koristi se podrazumevana slika iz koda.
- **Politika zakazivanja** — razmak između termina, korak ponuđenih termina, rok za samostalno otkazivanje, pragovi za pomeranje termina (videti `02-usluge-zakazivanje-termini.md`). Vrednosti se čuvaju u bazi i čitaju kroz `runtime-settings.cache.js`.
- **Valuta** — kod, simbol za prikaz, i pozicija simbola. Menja samo kako se cena prikazuje (npr. "2500 RSD" vs "€2500"); ne menja same podatke u bazi niti vrši konverziju valuta.

Izmene ovde su odmah aktivne, bez restart-a servera — sistem drži trenutne vrednosti u memoriji (`runtime-settings.cache.js`) i osvežava ih čim se sačuva izmena.

Ovo je namerno odvojeno od `business.config.js`, koji ostaje statičan, kod-definisan mesto sa podrazumevanim vrednostima za identitet biznisa (naziv, adresa, kontakt...), koje vrednosti iz admin panela nadjačavaju. Radno vreme se uređuje u adminu (`/admin/site-settings/radno-vreme`), a tekstovi poput stranice "O nama" u `SiteContent` (videti ispod).

**Plaćanje i recenzije**: da li se kartica nudi kao način plaćanja, da li se šalje molba za recenziju i Google link na koji vodi.

### Tekstovi sajta

Tekstovi na javnim stranicama (Sadržaj i marketing → Tekstovi sajta, `/admin/sajt/sadrzaj`) čuvaju se u drugom singleton dokumentu, `SiteContent`, i uređuju se u običnom web admin panelu (isti podaci su i dalje dostupni kroz API, `/api/v1/admin/site-content/*`). Svaka sekcija ima svoju stranicu za izmenu:

- **O nama** (`/o-nama`), **Politika privatnosti**, **Uslovi korišćenja** — uvod plus lista sekcija; svaka sekcija ima naslov, paragrafe, listu, zaključne paragrafe i opcione pod-sekcije (jedan nivo). Paragrafi mogu sadržati HTML (npr. link).
- **FAQ** — pitanja i odgovori.
- **Partnerski program** — uvod, koraci (redni broj se dodeljuje po redosledu) i prednosti.
- **Uvod na početnoj**, **Zašto mi**, **Uvod stranice Naš tim** — tekstovi i kartice na početnoj strani i strani tima.
- **Hero početne**, **Uvod stranice Usluge / Paketi / Blog**, **Uvod prodavnice** (uvod + „zašto kod nas“ kartice + česta pitanja), **Kontakt stranica i lokacija** (uvod, adresa, Google Maps embed, napomena o Google prijavi) — čuva se u bazi i izlaže kroz javni API (`GET /api/v1/home`, `/contact-page`, `/list-intro/:page`, `/testimonials`, `/blog/archive/:type/:slug`), pa EJS i Angular prikazuju isto.
- **SEO stranica** (`/admin/sajt/sadrzaj/seo-stranica`) — SEO naslov i opis svih 14 statičkih/listing stranica (početna, usluge, paketi, prodavnica, blog, tim, saradnici, kontakt, O nama, FAQ, politika, uslovi, partnerski program, klub). Backend je jedini izvor: isti podatak koristi EJS sajt i javni API `GET /api/v1/page-seo/:page` (title, description, canonical, robots, OG/Twitter, JSON-LD; početna nosi i Organization JSON-LD), a Angular frontend ga samo primenjuje.

Izmena je odmah vidljiva na sajtu, a svako čuvanje ulazi u audit log (`SITE_CONTENT_*_UPDATED`). Potrebna je dozvola `manage_site_content`.

### SEO ključne reči

Usluge, paketi, proizvodi i blog imaju posebnu SEO stranicu (`/…/:id/seo`) za ključne reči; saradnici imaju SEO naslov, opis i ključne reči direktno u formi za izmenu.

## Nadzor i izveštavanje

Administratori imaju pristup operativnom izveštavanju i tragu odgovornosti koji pokriva akcije preduzete na platformi — u potpunosti pokriveno u `10-logovi-i-revizija.md`. Odvojeno od toga, administratori vide i poslovne brojke — zakazivanja, prodaju, provizije, kupone — pokriveno u `13-poslovni-izvestaji.md`.

## Liste i tabele: podela po vremenu, veličina strane i sortiranje

- **Termini po vremenu.** Korisnik (`/nalog/termini`) i zaposleni (`/moj-nalog/termini`) vide termine podeljene na **Danas**, **Predstojeći** i **Prošli**. "Danas" i "Predstojeći" dele jedan spisak i jednu paginaciju (najbliži prvi), "Prošli" ima svoju (najnoviji prvi), pa jedan dan nikad ne bude presečen između dve strane. U adminu (`/admin/termini`) isto daje filter **Vreme** (Svi / Danas / Predstojeći / Prošli); kombinuje se sa filterima "Od/Do datuma" (važi strožija granica), a bez klika na zaglavlje kolone bira prirodan redosled. Granice dana su po beogradskom vremenu (`appointment-time-scope.util.js`).
- **Veličina strane.** Sve liste imaju izbor "Po strani": admin tabele (`ADMIN_PAGE_SIZES`), javni katalozi (`PUBLIC_PAGE_SIZES`), a nalozi korisnika, zaposlenog i partnera 10 / 20 / 50 (`portal-list.util.js`). `?limit=` prihvata samo ponuđene vrednosti; sve ostalo se vraća na podrazumevanu.
- **Sortiranje.** Admin tabele: klik na zaglavlje kolone (`?sortBy=&sortDir=`, samo kolone sa liste dozvoljenih). Nalozi: padajući meni "Sortiranje" (`?sort=`): najnovije/najstarije i najveći/najmanji iznos za provizije, isplate i porudžbine; termini su sortirani prirodno po vremenu (podela iznad). Nepoznata vrednost vraća podrazumevani redosled. Tabele provizija sada imaju i kolonu **Datum**.
- **Logovi.** Audit i aktivnost korisnika imaju izbor "Najnovije/Najstarije prvo".

## Telegram obaveštenja

Telegram grupa dobija kratku poruku za: nov, izmenjen, otkazan i prebačen termin, kupovinu paketa, novu i izmenjenu porudžbinu, nisko ili potrošeno stanje artikla, nov kontakt upit, nov utisak, novu registraciju i greške servera. Za ručno unet termin poruka o novom terminu se ne šalje. Podešava se kroz `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` i opcione teme (`TELEGRAM_*_THREAD`) u `.env`; bez toga se ništa ne šalje, a neuspelo slanje ne zaustavlja radnju koja ga je pokrenula.

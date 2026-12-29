# Korisnici, Role i Dozvole

## Tipovi naloga

Svaka osoba koja koristi platformu je **Korisnik**. Korisnički nalog je osnovni identitet — prijava, kontakt podaci, podešavanja. Pored tog osnovnog naloga, osoba može dodatno imati jedan specijalizovani profil:

- **Zaposleni** — neko ko obavlja usluge i može biti zakazan za termine.
- **Partner** — neko ko preporučuje klijente poslovanju putem sopstvenog referalnog linka i zarađuje proviziju na ono što ti referali kupe.

Jedna osoba, u principu, može biti više od jednog od ovih istovremeno (zaposleni koji je istovremeno i partner, na primer) — sistem je napravljen da to podržava bez konflikta.

## Role

Svaki Korisnik ima tačno jednu **Rolu**, i Rola je ono što zapravo određuje šta osoba može da vidi i radi. Seed pravi deset rola: četiri osnovne, četiri pomoćne (ispod) i dve klupske (`club member` i `club trainer`, videti `23-klub-clanstvo.md`).

- **Admin** — puna operativna kontrola nad platformom.
- **Zaposleni** — pristup sopstvenom kalendaru, dodeljenim terminima, i (ako je na proviziji) sopstvenoj zaradi.
- **Partner** — pristup sopstvenim alatima za referale i zaradi.
- **Korisnik** — podrazumevana rola za svakog ko se registruje; može da zakazuje termine i upravlja sopstvenim porudžbinama.

Pomoćne role (prioritet 30, odnosno 20) imaju samo pristup admin panelu i jednoj oblasti:

- **menadzer bloga** — blog, galerija, SEO, kategorije i tagovi.
- **menadzer usluga** — usluge, paketi, kategorije i tagovi.
- **menadzer prodavnice** — proizvodi i prodavnica. Porudžbine se dodaju ručno roli kad treba.
- **claude asistent** — nalog na koji se kače API tokeni (vidi `21-claude-asistent-pristup.md`); dozvole su samo gornja granica koju token dodatno sužava.

Kuponi, porudžbine, korisnici, marketing, pravne stranice, logovi i izveštaji ostaju kod admina. Ponovno pokretanje seed-a vraća ove role na zadate dozvole.

## Dozvole

Rola je definisana listom konkretnih **dozvola** — pojedinačnih mogućnosti kao što su upravljanje katalogom proizvoda, upravljanje kuponima, pregled operativnih logova, ili odobravanje isplata. Ovo je namerno granulirano: znači da platforma može podržati buduću rolu poput "menadžer prodavnice" ili "marketing koordinator" koja ima neke, ali ne sve, Admin mogućnosti, bez potrebe za novim kodom — samo novu Rolu sa odgovarajućom listom dozvola.

## Zaštita pri unapređenju

Kada neko bude unapređen u profil Zaposlenog ili Partnera, sistem mora da odluči da li Rola njegovog naloga treba da se promeni da odgovara tome. Svaka rola nosi rangiranje po **prioritetu** (Admin najviši, zatim Zaposleni, zatim Partner, zatim podrazumevana Korisnik rola najniža). Pravilo: unapređenje menja nečiju rolu samo ako nova rola ima *viši* rang od one koju osoba već ima.

Ovo postoji tako da unapređenje, recimo, Admina da bude i Partner (da bi testirao partnerski program, ili zato što je zaista i poslovni partner) nikada slučajno ne *degradira* njegov pristup — on zadržava svoju Admin rolu, dok istovremeno dobija Partner profil ispod nje sa sopstvenim referalnim linkom i praćenjem zarade.
## Sopstveni nalog i anonimizovan nalog

Administrator sebi ne može da promeni rolu, deaktivira, suspenduje, anonimizuje ili obriše nalog, ni u panelu ni kroz API; to može samo drugi administrator. Tako sajt ne može da ostane bez ijednog admina zbog pogrešnog klika.

Anonimizovan nalog (`deleted`) ne može ponovo da se aktivira niti verifikuje, jer su lični podaci trajno uklonjeni.

## Web sesije: kada prestaju da važe

Web sesija (14 dana) čuva kopiju role i dozvola iz trenutka prijave. Da ta kopija ne bi preživela promenu naloga, `sessionRevalidation` (`auth.middleware.js`) najviše jednom u 60 sekundi po sesiji proverava status naloga i `tokenValidAfter` (ista polja kao za Bearer token). Sesija se odjavljuje ako je nalog suspendovan/neaktivan/obrisan ili je `tokenValidAfter` noviji od trenutka prijave. `tokenValidAfter` se pomera pri suspendovanju/deaktivaciji, **promeni role korisnika** (korisnik mora ponovo da se prijavi) i **resetu lozinke**. Ako provera ne uspe (baza nedostupna), sesija se ne prekida.

**Izmena dozvola same role** ne odjavljuje nikoga, ali važi bez ponovne prijave: ista provera osvežava naziv role i spisak dozvola iz baze. U web sesiji to je najkasnije za 60 sekundi, a na API-ju (JWT) već na sledećem zahtevu. Ako rola korisnika više ne postoji (obrisana je), korisnik ostaje bez dozvola. Oznake `isEmployee` i `isPartner` se i dalje računaju pri prijavi.

## Trajno brisanje

Pored dozvole za oblast, **trajno brisanje u admin delu (web `/admin` i `/api/v1/admin`) sme samo rola `admin`** (`requireAdminForDelete`). Menadžerske role (blog, usluge, prodavnica) i druge prilagođene role mogu da deaktiviraju ili arhiviraju. Pokušaj se beleži u dnevniku revizije kao `PERMISSION_DENIED`; dugmad za brisanje im se ne prikazuju.

Nalozi sa dozvolom `access_admin_panel` posle lozinke (ili Google prijave) prolaze i dvostepenu proveru (TOTP kod iz aplikacije) pre nego što sesija postane prijavljena, vidi `22-otpornost-na-napade.md`. Pri prijavi (lozinka i Google) sesija dobija nov identifikator (`session.regenerate`), a `redirect` parametar prihvata samo putanju na istom sajtu (`/...`). Google prijava odbija suspendovane i nepotvrđene naloge, a postojeći lokalni nalog povezuje po email-u samo ako Google vrati `verified_email: true`.

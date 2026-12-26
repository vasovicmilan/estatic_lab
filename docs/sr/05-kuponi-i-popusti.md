# Kuponi i Popusti

## Šta je Kupon

**Kupon** je kod za popust koji se može iskoristiti na zakazivanje, kupovinu paketa, ili porudžbinu iz prodavnice. Može davati popust kao fiksni iznos ili kao procenat od kupovine, i može opciono biti ograničen na:

- Vremenski period u kome važi (ili bez isteka uopšte, za kod koji treba da važi neograničeno).
- Maksimalan broj ukupnih upotreba, i/ili maksimalan broj upotreba po pojedinačnom klijentu (bilo koji od njih može ostati neograničen).
- Koje konkretne usluge, pakete, ili proizvode sme da pokrije — ili bez ograničenja, važeći za bilo šta.

## Gde se Kupon može koristiti

Isti sistem kupona opslužuje tri različita konteksta kupovine — zakazivanje usluge, kupovinu paketa, i porudžbinu iz prodavnice. Zakazivanje i kupovina paketa dele jedan zajednički deo kupona (vrsta popusta, vrednost, ograničenja) — dosledno ponašanje bez obzira na koje od to dvoje kupon primenite.

**Porudžbine iz prodavnice su odvojene.** Katalog artikala ide od sitnog potrošnog materijala do skupih uređaja vrednih nekoliko hiljada evra, pa isti procenat ili iznos popusta retko ima smisla za oboje. Zato kupon ima **poseban, opcioni deo posvećen isključivo artiklima** — sopstvena vrsta popusta, vrednost, i ograničenja, potpuno nezavisna od dela za usluge/pakete. Ako taj deo nije eksplicitno podešen, kupon se **uopšte ne može iskoristiti** na porudžbini iz prodavnice, bez obzira šta kaže deo za usluge/pakete — namerno restriktivan podrazumevani izbor, da se referalni kod ili promotivni kod napravljen za usluge nikad slučajno ne primeni na skup uređaj.

Oba dela — za usluge/pakete i za artikle — mogu opciono imati **gornju granicu iznosa popusta**, bez obzira na to da li je popust procenat ili fiksan iznos. Ovo je posebno bitno kod procentualnog popusta: procenat koji je razuman za uobičajenu uslugu može biti neproporcionalno visok kada se primeni na skup artikal, pa granica deluje kao sigurnosna mreža.

## Isključivanje cele kategorije artikala iz kupona

Gornja granica popusta (iznad) rešava problem "procenat je previsok u dinarima" za skup artikal, ali ne rešava drugi, stvarniji problem: neki artikli (tipično veliki/skupi uređaji) se uopšte ne prodaju po fiksnom katalogu popusta — cena se dogovara pojedinačno, uređaj po uređaj. Za takve artikle nije dovoljno "ograničiti" popust, treba ga **potpuno isključiti**.

Pokušaj da se to reši ručnim nabrajanjem (belom listom `Važi samo za proizvode`, ili obrnuto - nabrajanjem svega OSIM par artikala) ne skalira: katalog raste, i svaki novi skup artikal bi zahtevao ručnu izmenu svakog postojećeg partnerskog kupona da bi ostao van dosega. Zato kupon ima poseban mehanizam za ovo, u istom "artikli" bloku:

- **`Isključi kategoriju artikala`** — admin jednom, na samom kuponu, označi celu kategoriju (npr. "Aparati i oprema") kao isključenu. Svaki artikal koji trenutno pripada toj kategoriji, ili bilo kojoj njenoj podkategoriji, je automatski van dosega ovog kupona — a što je najbitnije, **svaki budući artikal** dodat u tu (pod)kategoriju je isto tako automatski isključen, bez ikakve naknadne izmene ovog ili bilo kog drugog kupona.
- **Isključenje uvek pobeđuje.** Čak i ako je konkretan artikal iz isključene kategorije slučajno naveden i na beloj listi (`Važi samo za proizvode`), isključenje po kategoriji ipak odlučuje - nema nagađanja oko toga koje pravilo "jače važi", isključenje je apsolutni veto.
- **Porudžbina sa mešovitom korpom se u potpunosti odbija.** Ako korpa sadrži i artikal koji kupon pokriva i artikal iz isključene kategorije, kupon se ne primenjuje uopšte na tu porudžbinu (a ne samo delimično, na "dozvoljeni" deo) - poruka pri pokušaju jasno imenuje **koja konkretna kategorija** je problem (npr. "Kupon ne važi za sledeće artikle u korpi (kategorija: Aparati i oprema)"), umesto generičkog "kod nije validan" koje bi ostavilo kupca da nagađa zašto. Klijent onda ili ukloni taj artikal iz korpe, ili poruči ga posebno bez koda.

Ovaj mehanizam je nezavisan od gornje granice popusta - mogu se koristiti zajedno (npr. kupon koji ima granicu za jeftinije artikle, a potpuno isključuje kategoriju uređaja) ili odvojeno.

## Kuponi i partnerski program

Kupon može opciono biti povezan sa konkretnim **Partnerom**. Baš ova razlika je ono što razdvaja običan promotivni kod za popust (sezonski kod za rasprodaju, kod za lojalnost, i slično) od pravog **referalnog koda** koji zarađuje proviziju za partnera kome pripada kada se iskoristi. Pogledajte `06-partnerski-program.md` za kompletnu logiku referala i provizije — ovaj fajl pokriva samo mehaniku popusta, koja funkcioniše identično bez obzira da li je kod slučajno povezan sa partnerom ili ne.

## Kupon dobrodošlice

Prilikom svake registracije — bilo lozinkom, bilo preko Google-a — korisnik automatski dobija email sa kodom **DOBRODOSLI10** (10% popusta), koji važi za usluge i pakete, a uz uključen modul prodavnice i za porudžbine artikala. Kod je zajednički za sve nove korisnike; zaštita od višestrukog korišćenja istog kupona od strane istog korisnika ide preko postojećeg `maxUsesPerUser` ograničenja na samom kuponu (podrazumevano 1), ne preko generisanja posebnog koda po korisniku.

**Vraćanje kupona pri otkazivanju.** Kada se termin otkaže, odbije ili obriše, korišćenje kupona se vraća: `usedCount` se smanjuje, a zapis korisnika se uklanja iz `usageHistory`, pa korisnik (i kupon u celini) mogu ponovo da ga iskoriste. Isto važi za porudžbinu pri otkazivanju. Ponovno otvaranje otkazanog termina/porudžbine ponovo troši kupon; ako je u međuvremenu dostignut limit (`maxUses` ili `maxUsesPerUser`), vraćanje u status "na čekanju" završava greškom 400. Završeni termini, nedolasci i vraćene porudžbine zadržavaju iskorišćenje.

**Paketi.** Kupon kupljen uz paket se vraća automatski kada se paket otkaže ili obriše *a nijedna sesija nije iskorišćena ni rezervisana*. Čim je bar jedna sesija odrađena, popust je realizovan i iskorišćenje ostaje (admin ga i dalje može ručno osloboditi). Otkazivanje paketa je blokirano dok postoje termini na čekanju ili potvrđeni termini koji ga koriste.

**Admin pregled na stranici kupona** (`/admin/kuponi/detalji/:id`): zbirni pregled (iskorišćeno/preostalo, ukupan dat popust, broj vraćenih), tabela aktivnih iskorišćenja (datum, korisnik, termin/porudžbina/paket sa linkom i trenutnim statusom, popust) i **istorija vraćanja** (kada, koga, automatski ili ručno, ko je oslobodio, napomena). Dugme **Oslobodi** pored svakog iskorišćenja vraća kupon ručno (opcioni razlog; beleži se u audit log kao `COUPON_USE_RELEASED`). Oslobođeno iskorišćenje nestaje iz aktivnih i ostaje samo u istoriji vraćanja.

Kupon se kreira automatski, lenjo, pri prvoj registraciji ikada (`coupon.service.js`'s `ensureWelcomeCoupon`) — nije potrebno ručno ga praviti u admin panelu. Ako se greškom obriše, sledeća registracija će ga ponovo napraviti sa istim podrazumevanim podešavanjima (10%; `productDiscount` blok dobija samo kad je prodavnica uključena). To su samo početne vrednosti: već postojeći kupon se ne menja automatski, pa popust na artikle za ranije napravljen kod uključuje admin.

Podrazumevana podešavanja (procenat, vrednost, kod) se mogu promeniti u svakom trenutku direktno iz admin panela (Marketing → Kuponi) — jednom kreiran, kupon se dalje ponaša kao bilo koji drugi i ne prepisuje se pri sledećim pozivima `ensureWelcomeCoupon`. Sam kod je definisan u `src/config/marketing.config.js` (`WELCOME_COUPON_CODE`, `WELCOME_COUPON_DISCOUNT_VALUE`) — ako se kod ikad promeni tamo, prethodno kreirani kupon sa starim kodom ostaje u bazi kao običan kupon i mora se ručno obrisati/deaktivirati.

## Kupon za napuštenu korpu

Drugi podsetnik za napuštenu korpu (vidi `18-marketing-seo-blog-newsletter.md`) nosi kod **VRATISE10** (10% popusta). Kupon se pravi automatski, lenjo, pri prvom slanju (`ensureCartAbandonmentCoupon`). Zajednički je za sve korisnike, `maxUsesPerUser` je 1, a pošto ima i blok `productDiscount`, važi i za artikle iz prodavnice, ne samo za usluge i pakete. Kod i procenat su u `src/config/marketing.config.js`.

## Kod zaposlenog na vizitki

Kupon može biti vezan i za **zaposlenog** (polje `employee`, u formi „Kod zaposlenog - vizitka“). Služi da link sa vizitke (`/vizitka/:slug`) primeni popust. Polje `employee` samo povezuje vizitku sa kuponom i ne stvara proviziju. Zarada od dovedenog klijenta ide kroz partnerski program: zaposleni dobije i partnerski profil (isti korisnik), a njegov kupon dobije i polje `partner` sa tim profilom. Tada se pri završenom terminu, porudžbini ili kupovini paketa upisuje partnerska provizija po stopama tog partnera (stranica „Partnerski nalog“, odvojeno stanje i isplate). Zaposleni na proviziji uz to dobija svoj procenat za obavljen posao; ta dva unosa su nezavisna (`earnerType` je različit), pa se ne sudaraju. Zaposleni na fiksnoj plati nema procenat za rad, ali partnerska zarada važi i za njega. Link sa vizitke upisuje kod u kolačić na 30 dana, kao i svaki `?code=` link. Ako zaposleni ima više kupona, uzima se najnoviji aktivan, važeći i neiskorišćen (prazan `validFrom` ili `validUntil` znači bez ograničenja; kupon sa dostignutim `maxUses` se preskače). Brisanje zaposlenog skida vezu sa svih njegovih kupona (kuponi ostaju). Vidi `20-tocak-materijali-vizitka-eur.md`.

## Vaučeri i kuponi sa stanjem

**Vaučer** je plaćen poklon: klijent (ili neko ko mu ga kupuje) uplati u salonu ili elektronski po dogovoru, a admin ga izda u **Marketing → Vaučeri** (`/admin/vauceri`, dozvola `MANAGE_COUPONS`). Vaučer nije nov sistem popusta, već tanak sloj preko jedinstvenog kupona (`origin: "voucher"`), pa se kod primenjuje na isti način kao svaki drugi kupon, uključujući automatsko primenjivanje iz linka `?code=`.

Admin unosi uglavnom **email primaoca** i iznos koji je uplaćen (`amountPaid`; 0 = poklon salona). Čim se vaučer sačuva, primaocu odlazi email sa kodom (`VAUCER-XXXXXX`) i dugmetom koje vodi na zakazivanje sa već primenjenim kodom (`/zakazivanje/:slug?code=…`, ili na listu usluga kada vaučer pokriva više usluga). Isti email se može ponovo poslati iz detalja vaučera.

Dva tipa:

- **Usluga (besplatan tretman)** — kupon od 100% za izabrane usluge, jedno korišćenje. Ne važi za kupovinu paketa ni za proizvode iz prodavnice.
- **Iznos** — kupon sa stanjem (`hasBalance: true`, fiksni popust u visini iznosa, bez ograničenja broja korišćenja). Može se potrošiti kroz više zakazivanja; ostatak ostaje na vaučeru. Preostali iznos se **računa** iz istorije korišćenja (iznos − zbir datih popusta), pa otkazivanje termina vraća novac na vaučer bez ikakvog posebnog koraka. Dupla potrošnja pri istovremenim zakazivanjima sprečava atomski uslov u `redeemCoupon`.

Rok važenja je podrazumevano 90 dana (najviše 3 godine). Stanja: aktivan, delimično iskorišćen, iskorišćen, istekao, otkazan. Otkazivanje gasi kupon; vaučer za uslugu koji je već iskorišćen ne može se otkazati. Vaučeri i kuponi točka sreće se ne prikazuju u običnoj listi kupona (`excludeOrigin`). Uticaj na izveštaje: vidi `13-poslovni-izvestaji.md`.

### Zahtev za vaučer preko kontakt forme

Posetilac može da naruči vaučer sam: `/kontakt?tema=Poklon%20vaučer` (opciono `&vrsta=usluga` ili `&vrsta=iznos`) otvara kontakt formu sa dodatnim poljima: vrsta (usluga ili iznos), usluga ili iznos (500–200.000 RSD), email i ime primaoca, potpis, poruka za vaučer i **način uplate** (u salonu ili elektronski, po dogovoru). Slobodna poruka tada nije obavezna. Nema promena u šemi: podaci se upisuju kao blok "--- Zahtev za poklon vaučer ---" na kraj poruke (`src/utils/voucher-request.util.js`), pa admin vidi sve u detalju kontakta (`/admin/kontakti`), javlja se klijentu sa podacima za uplatu i tek po uplati izdaje vaučer u `/admin/vauceri`. Isto važi i za API (`POST /api/v1/public/contact`). Obaveštenje adminu na email sada escapuje tekst poruke i čuva prelome redova.

# Partnerski / Referalni Program

Ovo je referalni sistem platforme: partneri preporučuju klijente putem sopstvenog linka, i zarađuju proviziju na ono što ti referali kupe. Ovaj fajl pokriva ceo program od početka do kraja.

## Kako se referal pripisuje

Svaki partner ima jedinstven referalni kod, ugrađen u sopstveni link koji deli (`beautymedica.rs/?code=NJEGOVKOD`, ili link ka konkretnoj usluzi, paketu, ili proizvodu sa istim kodom). U trenutku kada bilo ko poseti sajt sa tim kodom u URL-u — bilo koja stranica, ne samo početna — to se pamti za tog posetioca narednih 30 dana, bez obzira koliko drugih stranica pregleda u međuvremenu ili da li završi kupovinu tokom te iste posete.

Ovo znači da partner ispravno dobija zasluge čak i kada preporučeni klijent razgleda neko vreme, ode, i vrati se kasnije da zaista zakaže ili kupi nešto — sve dok je u okviru tog perioda od 30 dana.

## Gde se pripisivanje automatski primenjuje

Kada preporučeni posetilac dođe do trenutka stvarnog završavanja zakazivanja ili plaćanja, njegov zapamćeni referalni kod se automatski primenjuje kao popust — klijent dobija korist od partnerovog koda bez potrebe da ga sam pamti ili ponovo unosi. Ovo se dešava nezavisno za zakazivanja i za plaćanja u prodavnici, tako da posetilac koji je referiran dok je razgledao uslugu i dalje može da dobije taj isti referal ispravno prepoznat kasnije ako umesto toga kupi nešto iz prodavnice, i obrnuto.

## Pažljivo pripisivanje kod opštih upita

Jedino mesto gde se pripisivanje referala namerno strogo ograničava je opšti kontakt formular. Referal se pripisuje kontakt upitu samo kada je posetilac došao na kontakt stranicu iz *konkretnog* razloga vezanog za taj referal — na primer, prateći link "kontaktirajte nas o ovom paketu". Posetilac koji je u nekom trenutku bio referiran, ali kasnije pošalje potpuno nepovezan, opšti upit, nema taj upit pripisan referalu. Ovo štiti od toga da partner dobije zasluge za nešto što uopšte nije imalo veze sa njegovim referalom.

## Šta zapravo zarađuje proviziju partneru

Provizija se generiše konkretno kada se iskoristi referalni kod koji pripada partneru na kupovini — zakazivanju, kupovini paketa, ili porudžbini iz prodavnice. Obični promotivni kod za popust (koji nije povezan ni sa jednim partnerom) nikada ne generiše proviziju, bez obzira kako se koristi; samo pravi referalni kod to čini.

Tri vrste kupovina mogu generisati proviziju partneru, i svaka se obrađuje sa tajmingom prilagođenim tome koliko je ta vrsta kupovine zaista povratna:

- **Zakazan termin** — provizija postaje isplativa čim je termin označen kao završen. Kada je usluga zaista pružena, ne postoji ništa što bi to još moglo da poništi.
- **Porudžbina iz prodavnice** — provizija počinje na čekanju i priznaje se samo za porudžbinu koja je prošla normalan tok: odmah kada dobije status **Završeno**, ili automatski kada je u statusu **Dostavljeno** i od dostave prođe rok za vraćanje (podrazumevano 14 dana, menja se u podešavanjima). U svakom drugom statusu (na čekanju, u obradi, poslato) provizija ostaje na čekanju, bez obzira koliko je porudžbina stara. Ako je porudžbina otkazana ili vraćena, provizija se stornira, i kada je već bila priznata (kasno vraćanje). Ako je do tada i isplaćena, partner je u minusu koji se odbija od sledeće zarade. Ako se otkazana porudžbina ponovo otvori, stornirana provizija se vraća na čekanje i dalje važe ista pravila.
- **Kupovina paketa** — pošto se paket plaća i evidentira u trenutku kupovine (ne kroz onlajn plaćanje koje bi još moglo biti osporeno), provizija na njemu odmah postaje isplativa. Ako je kupovina paketa kasnije otkazana, provizija koja je već odobrena za nju se ispravno poništava.

## Partneri i provizija zaposlenih su nezavisni jedno od drugog

Referirana kupovina paketa i provizija zaposlenog koja se kasnije zaradi kada neko zaista iskoristi seansu iz tog paketa su dve potpuno odvojene stvari. Partner zarađuje svoju proviziju jednom, kada je referal doveo do same prodaje. Odvojeno, ako zaposleni na proviziji obavi seansu iz tog paketa, njegova sopstvena provizija se računa na stvarnu vrednost usluge koju je obavio — pogledajte `07-naknade-zaposlenih.md` za tačno kako se to pravedno vrednuje iako klijent ne plaća ništa novo na tom konkretnom terminu.

## Zaposleni koji je i partner (vizitka)

Isto lice može imati profil zaposlenog i partnerski profil. To je predviđen način da zaposleni zarađuje i na dovedenim klijentima: njegova vizitka (`/vizitka/:slug`) nosi kupon vezan za njega (`Coupon.employee`), a taj kupon ima i polje `partner` sa njegovim partnerskim profilom. Vizitka je samo veza između ta dva sveta, sistem nema poseban mehanizam za to.

Šta se upiše kad klijent dođe preko vizitke, zakaže kod tog zaposlenog i termin se završi:
- **Partnerska provizija** (`earnerType: partner`): stopa partnera za usluge i pakete (ili za artikle) na iznos koji je klijent stvarno platio, nakon popusta kupona, uz eventualnu gornju granicu.
- **Provizija za rad** (`earnerType: employee`), samo ako je zaposleni na proviziji: njegov procenat na isti iznos, uz minimum po seansi kad je cena snižena kuponom (vidi `07-naknade-zaposlenih.md`). Zaposleni na fiksnoj plati nema ovaj unos.

Partnerska provizija se ne oduzima od osnovice zaposlenog: oba procenta se računaju od iste plaćene cene. Primer: usluga 5.000 RSD, kupon 5%, plaćeno 4.750 RSD. Partner sa 10% dobija 475 RSD, zaposleni na proviziji od 30% dobija 1.425 RSD. Dva unosa su različitog tipa, pa se ne sudaraju (jedinstveni indeks uključuje `earnerType`). Stanje i isplate su odvojeni: zaposleni vidi zaradu za rad u „Moj nalog“, a partnersku u „Partnerski nalog“. Pristup partnerskom nalogu zavisi od postojanja partnerskog profila, a ne od role.

## Odvojena stopa za usluge/pakete i za artikle

Svaki partner ima **dve nezavisne stope provizije** — jednu za zakazivanja i kupovine paketa, drugu za porudžbine iz prodavnice — umesto jedne jedinstvene stope za sve. Razlog je katalog artikala: ide od sitnog potrošnog materijala do uređaja vrednih nekoliko hiljada evra, pa stopa koja ima smisla za termin retko ima smisla i za takvu prodaju.

Uz svaku od te dve stope, partner opciono može imati i **gornju granicu iznosa provizije po pojedinačnoj transakciji** — nezavisno od same stope. Ovo je poslednja linija odbrane: čak i ako je stopa greškom postavljena previsoko za neki konkretan slučaj, jedna transakcija ne može generisati neproporcionalno visoku proviziju.

## Zahtev i primanje isplate

Partner u bilo kom trenutku može da vidi svoje tekuće brojke: koliko je ukupno zaradio, koliko mu je već isplaćeno, koliko je trenutno rezervisano (zahtevi za isplatu koji još nisu isplaćeni), i koliko je zaista raspoloživo da zatraži odmah. Može zatražiti isplatu za bilo koji iznos do onoga što je trenutno raspoloživo.

Administrator pregleda zahteve za isplatu i može ih odobriti, označiti kao isplaćene, ili odbiti uz objašnjenje — ili direktno evidentirati isplatu bez čekanja na zahtev, za slučajeve obrađene van uobičajenog toka zahteva (i ona se posle upisa još jednom proverava prema raspoloživom stanju, pa dvostruki klik ne može da isplati više od zarađenog). Bez obzira koji put se koristi, partner biva obavešten putem email-a čim se status njegove isplate promeni, tako da uvek zna gde stvari stoje bez potrebe da pita.

## Partnerov sopstveni panel

Svaki partner ima ličnu oblast naloga koja pokriva:

- Pregled trenutnog stanja i brz način da zatraži isplatu.
- Kompletnu, pretraživu istoriju svake provizije koju je zaradio, sa mogućnošću filtriranja po statusu i po vrsti kupovine iz koje potiče.
- Kompletnu istoriju svakog zahteva za isplatu koji je podneo i njegovog ishoda.
- Stranicu "katalog" koja navodi usluge, pakete, i (kad kod pokriva artikle) proizvode sa sajta, svaki sa već ugrađenim ličnim referalnim linkom spremnim za kopiranje — tako da deljenje konkretne ponude ne zahteva ručno sastavljanje linka. Lista proizvoda je **filtrirana na osnovu stvarne podobnosti** za partnerov kod — poštuje i belu listu (`applicableProducts`, ako je podešena) i isključene kategorije artikala (pogledajte `05-kuponi-i-popusti.md`), tako da partner nikad ne dobije link koji izgleda kao da radi, a na checkout-u tiho ne važi. Ako kod isključuje neku kategoriju, stranica to i eksplicitno navodi po imenu, umesto da artikli iz nje jednostavno nestanu bez objašnjenja.

## Jedna provizija po izvoru

Za isti termin, porudžbinu ili kupovinu paketa može postojati najviše jedna provizija po vrsti primaoca (zaposleni, partner); to garantuje jedinstveni indeks u bazi, a ne samo provera pre upisa. Ponovljen događaj „završeno“ ili istovremeni zahtevi stoga ne mogu duplo da knjiže istu proviziju. Napomena za produkciju: indeksi se grade pri prvom pokretanju — ako u bazi već postoje duplikati, prvo ih očistiti.

## Analitika partnera

Tab **Analitika** (`/moj-partner-nalog/analitika`): zarada i promet po mesecima, prodaja po izvoru, iskorišćenost kodova i broj članova kluba koje je partner doveo. Nema imena ni kontakata kupaca. Provizije i Isplate su podtabovi.

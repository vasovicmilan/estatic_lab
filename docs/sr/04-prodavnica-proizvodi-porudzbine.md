# Prodavnica, Proizvodi i Porudžbine

## Katalog proizvoda

Pored usluga, platforma prodaje fizičke **Proizvode** (maloprodajne artikle, proizvode za negu kod kuće, i slično). Svaki proizvod može imati više **varijacija** — različite veličine, formulacije, ili konfiguracije — svaka sa sopstvenom cenom i nivoom zaliha koji se prati nezavisno.

## Vrste artikala i unos

**Vrsta artikla** (`productKind`) određuje samo koja polja nudi forma u adminu. Sve vrste čuvaju iste podatke o varijanti, pa se vrsta može menjati bez gubitka unetog.

| Vrsta | Šta se unosi po varijanti |
|---|---|
| Odeća | veličina, boja, materijal, mere |
| Obuća | broj (36–46), boja, materijal |
| Torbe i dodaci | boja, materijal |
| Jedan artikal | samo cena i zalihe |
| Varijante po nazivu | naziv (pakovanje, zapremina, model) |
| Uređaj ili oprema | naziv, uz polja za dostavu i dostupnost |

Vrsta se bira u prvom koraku unosa; podrazumevana je `DEFAULT_PRODUCT_KIND`. Kod odeće, obuće i dodataka varijante se prave odjednom iz izabranih boja i veličina. Polja za dostavu i dostupnost (način dostave, cena na upit, po narudžbini) sakrivena su iza dugmeta "Dostava i dostupnost (napredno)" kod vrsta kojima obično ne trebaju. Artikli bez upisane vrste dobijaju je procenom iz postojećih varijanti.

## Preporuke uz artikal

- **Uz ovo ide** (`crossSellProducts`) — admin ručno bira dodatke. Prikazuju se na stranici artikla, u korpi i u mejlovima za napuštenu korpu. U korpi i mejlu samo artikli na stanju, i nikad ono što je već u korpi.
- **Slični proizvodi** (`relatedProducts`) — ručni izbor; ako je prazan, sajt prikazuje najnovije artikle na stanju iz istih kategorija.

Svaki blok prikazuje najviše 4 artikla.

## Korpa i plaćanje

Klijenti kreiraju korpu (bilo da su prijavljeni ili razgledaju kao gosti) i prolaze kroz standardan proces plaćanja: kontakt i podaci za dostavu, opcioni kod za popust, i potvrda porudžbine. Gosti potvrđuju porudžbinu putem sigurnog linka poslatog na email, tako da ne moraju da kreiraju nalog da bi završili kupovinu.

## Životni ciklus porudžbine

Porudžbina prolazi kroz definisan niz dok se realizuje:

**Na čekanju → U obradi → Poslato → Dostavljeno → Završeno**

Usput, porudžbina može umesto toga biti **otkazana** (pre slanja), **vraćena** (nakon što je klijent primi), ili joj **novac vraćen**.

**Završeno** se ne može otkazati, ali roba i posle toga može da se vrati. Isporučena porudžbina **sama prelazi u „Završeno“** kad od dostave prođe rok za vraćanje (`orderCommissionGraceDays`, podrazumevano 14 dana). Datum završetka je dan isteka roka, a kupcu se tada ne šalje mejl. Uplata se pri tome nikad ne izmišlja: neplaćena porudžbina ostaje u „Očekivano“.

### Vraćanje dela porudžbine

Na strani isporučene ili završene porudžbine upisuje se koliko komada se vraća po stavci:
- vraćena vrednost nosi svoj deo popusta, a dostava se ne vraća
- roba se vraća na zalihe, osim ako je označena kao oštećena
- novac se vraća samo u iznosu koji admin upiše
- provizija partnera se smanjuje na ono što je kupac zadržao, i kad je već priznata
- kad se vrati i poslednji komad, porudžbina prelazi u „Vraćeno“

### Uplate

Porudžbine, termini i kupljeni paketi imaju istu evidenciju uplata (`payment.service.js`, kolekcija `payments`). Način je **keš** ili **na račun**; **kartica** se nudi tek kad se uključi u Podešavanjima sajta (samo evidencija, ne naplata na sajtu).
- Uplata može u delovima, ali ne preko duga; povraćaj ne može preko uplaćenog.
- Unos se ne briše, nego se pogrešan **stornira** i ostaje u istoriji.
- Povraćaj na već izmirenom računu (npr. reklamacija) ne pravi nov dug.
- Zapisi od pre ove evidencije nemaju `paidAmount`: završeni se računaju kao plaćeni, ostali kao neplaćeni.

## Popusti na porudžbinama

Porudžbina može nositi jedan kod za popust, primenjen prilikom plaćanja, na isti način kao i zakazivanje. Pogledajte `05-kuponi-i-popusti.md` za kako kodovi za popust funkcionišu i na šta mogu biti ograničeni.

## Ručno kreiranje porudžbine

Administrator može direktno da napravi porudžbinu (`/admin/porudzbine/rucno-kreiranje`) — za telefonske porudžbine, poklone, pakete proizvoda i artikle sa "cenom na upit". Porudžbina zaobilazi korpu i potvrdu emailom, ali posle toga se ponaša kao svaka druga (isti statusi, isti email kupcu, ista provizija pri završetku).

- **Više proizvoda** — dugmetom "Dodaj proizvod" dodaje se red po proizvodu (proizvod, varijanta, količina), do 20 stavki. Zalihe se skidaju za svaku stavku u istoj transakciji: ako za bilo koju nema dovoljno, ništa se ne upisuje.
- **Cena po proizvodu** — polje je podrazumevano prazno i znači kataloška cena varijante. Ako kupac nije platio redovnu cenu za neki proizvod, upiši cenu po komadu samo u taj red; ostali ostaju na katalošku. Upisana `0` je prava cena (besplatno), ne "prazno".
- **Finalna cena proizvoda** — opciono polje. Kad je popunjeno, **zamenjuje sve** cene proizvoda, i kataloške i ručno upisane: zbir proizvoda biće tačno taj iznos. Pošto se u porudžbini čuva cena svake stavke (za prikaz, račun i izveštaj prodaje po proizvodu), finalni iznos se srazmerno raspoređuje na stavke prema njihovim cenama pre zamene, tako da stavke uvek daju tačno finalni iznos (razlika od par para ide na poslednju stavku). Ako su sve stavke bile na 0, deli se po količini. Dostava se unosi posebno i dodaje preko finalne cene.
- **Cena na upit** — proizvod označen kao "cena na upit" zahteva ili ručnu cenu u svom redu ili finalnu cenu cele porudžbine; sistem nikad ne uzima njegovu internu referentnu cenu kao naplaćenu.
- Forma uživo prikazuje zbir proizvoda, dostavu i ukupno, a posle greške (npr. nema zaliha) zadržava sve što je uneto. U audit logu ostaje zabeleženo koje stavke i koja finalna cena su uneti.

## Izmena telefona i adrese

Dok je porudžbina „Na čekanju“ ili „U obradi“, administrator na strani porudžbine može da ispravi telefon i adresu za dostavu. Posle slanja izmena nije moguća. Menja se samo ta porudžbina, ne i nalog kupca, a izmena ostaje u audit logu.

## Dostava

Katalog proizvoda ide od sitnog potrošnog materijala do velikih/teških uređaja koji se ne mogu poslati redovnom poštom. Svaki proizvod je označen kao **standardna** dostava (uobičajena, fiksna cena, obračunata automatski pri plaćanju) ili **teretna** (veliki/teški artikal).

Kada korpa sadrži bar jedan artikal iz teretne kategorije, cena dostave se ne obračunava automatski — porudžbina ide na čekanje procene, a administrator ručno unosi stvarnu cenu dostave (npr. nakon dogovora sa kurirskom službom) pre nego što klijent uopšte može da potvrdi porudžbinu putem linka koji je dobio na email. Ovo sprečava da porudžbina sa neispravnom (ili nikakvom) cenom dostave ikad postane finalna.
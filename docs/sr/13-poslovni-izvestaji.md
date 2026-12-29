# Poslovni Izveštaji

Platforma odvojeno prati dve vrste izveštaja. `10-logovi-i-revizija.md` pokriva **operativno** stanje sajta — saobraćaj, greške, brzinu odgovora. Ovaj fajl pokriva **poslovne** brojke — koliko se zarađuje i kroz koje kanale: zakazivanja, prodavnicu, pakete, provizije i kupone. To su dva različita pitanja, pa i dva odvojena sistema izveštavanja, iako dele isti obrazac (tekući period uživo, istorija sačuvana po periodu, email sa PDF prilogom).

## Šta izveštaj sadrži

Svaki poslovni izveštaj ima osam celina:

- **Zakazivanja** — ukupan broj termina, prihod, stopa ne-pojavljivanja klijenata, raspodela po statusu termina, i razbijanje prihoda po usluzi (sve varijante iste usluge zajedno) i po terapeutu.
- **Prodavnica** — ukupan broj porudžbina, prihod, prosečna vrednost porudžbine, i najprodavaniji proizvodi. Broj porudžbina se računa po danu poručivanja, a prihod po danu **završetka**, umanjen za vraćenu robu.
- **Paketi** — koliko je paketa prodato u periodu i kako se došlo do prihoda od njih: vrednost po cenovniku (bruto) minus dati popusti (kuponi / popust paketa) jednako je prihodu od paketa. Uz to: prosečna cena paketa, razrada po pojedinačnom paketu, koliko je seansi prodato a koliko iskorišćeno u periodu, koliko je kupovina bilo uz kupon i koliko je kupovina otkazano (otkazane se ne uračunavaju u prihod, ali se prikazuju zasebno da se razlika vidi). Paket se knjiži u periodu u kom je **prodat**; termini plaćeni iz paketa nose cenu 0 i ne dodaju prihod, pa se ništa ne računa dvaput. Izveštaji sačuvani pre uvođenja ove razrade prikazuju samo broj paketa i prihod, uz napomenu o tome.
- **Ukupan prihod** — zbir prihoda od završenih termina, završenih porudžbina, prodatih paketa i uplata za izdate vaučere (samo za uključene module), prikazan na vrhu izveštaja, u emailu, u PDF-u i na pregledu.
- **Naplata** — koliko je novca stvarno primljeno i koliko se još čeka:
  - **Naplaćeno**: uplate evidentirane u periodu i uplate za izdate vaučere, umanjene za povraćaje, sa podelom na keš i na račun.
  - **Očekivano**: neplaćeni ostatak za termine, porudžbine i pakete iz tog perioda, uz izdvojen deo koji je već isporučen, a nije plaćen.
  - Zbir ta dva ne mora biti jednak prihodu, jer uplata može da stigne u drugom periodu. Članarine kluba nisu uračunate. Izveštaji sačuvani pre ove evidencije nemaju taj blok.
- **Provizije** — koliko su zaposleni i partneri zaradili i koliko im je već isplaćeno u tom periodu (videti `07-naknade-zaposlenih.md` i `08-isplate-i-stanja.md` za kako se sami iznosi računaju).
- **Kuponi** — koliko puta su kuponi iskorišćeni i koliki je ukupan dat popust, razloženo po pojedinačnom kuponu.
- **Vaučeri** — izdati, uplaćeno i iskorišćena vrednost (videti odeljak o vaučerima niže).

## Periodi

Izveštaj postoji u pet varijanti: dnevni, nedeljni, mesečni, kvartalni i godišnji. Granice svakog perioda (kad tačno počinje i završava se "dan" ili "nedelja") računaju se u vremenskoj zoni poslovanja (Europe/Belgrade), ne u UTC-u na kom server radi — bez toga bi granica dana pomerena za dva sata dovela do toga da poneki termin iz kasnih večernjih sati upadne u pogrešan dan.

## Tekući period naspram istorije

Ovo je najbitnija razlika za razumevanje sistema: **tekući, još nezavršen period** i **istorija završenih perioda** funkcionišu na potpuno različit način.

Tekući period — recimo, današnji dan pre nego što se završi — nikad se ne čuva u bazi. Umesto toga, svaki put kad se otvori početna stranica poslovnih izveštaja u administraciji, brojke se preračunavaju uživo, u tom trenutku, direktno iz zakazivanja i porudžbina koje postoje do tog momenta. To je namerno: period koji je još u toku nema konačne brojke, pa čuvanje "trenutnog stanja" u bazi ne bi imalo smisla — sledećeg minuta bi već bilo zastarelo. Isti princip se koristi i za operativne izveštaje u `10-logovi-i-revizija.md`.

Kad se period zaista završi (prošao je ceo dan, cela nedelja, itd.), sistem generiše i sačuva njegov izveštaj, koji je zatim vidljiv u istoriji. Porudžbina se često završi, plati ili vrati tek posle toga, pa se izveštaj **dopunjava još 100 dana**: svake noći za nekoliko poslednjih perioda (`business-report-refresh`) i svaki put kad se otvori. Mejl prikazuje stanje u trenutku slanja. Stariji izveštaji se više ne menjaju.

## Automatsko i ručno generisanje

Za svaki tip perioda postoji zakazani noćni zadatak koji, čim se period završi, izračuna i sačuva njegov konačan izveštaj, a zatim ga pošalje administratoru na email. Isto se može pokrenuti i ručno, po istom obrascu kao operativni izveštaji:

```
npm run report:business-daily
npm run report:business-weekly
npm run report:business-monthly
npm run report:business-quarterly
npm run report:business-yearly
```

Ovo je korisno kad treba odmah generisati izveštaj za prethodni period bez čekanja na noćni ciklus, ili kad se ručno proverava da li izveštavanje radi ispravno.

## Email i PDF

Svaki sačuvan (ne tekući) izveštaj se šalje administratoru na email, sa istim brojkama prikazanim i u administraciji. Uz email ide i **PDF verzija** izveštaja kao prilog — pogodna za arhiviranje ili deljenje van sistema. Ista PDF verzija se može preuzeti i naknadno, u bilo kom trenutku, sa stranice detalja bilo kog sačuvanog izveštaja u administraciji, dugmetom "Preuzmi PDF".

Generisanje PDF-a ne može da zaustavi slanje email-a — ako iz nekog razloga PDF ne uspe da se napravi, email sa brojkama ipak stiže, samo bez priloga.

Svi PDF izveštaji na platformi (poslovni izveštaj i potvrda porudžbine) koriste ugrađen font koji ispravno prikazuje sve znakove srpske latinice (š, đ, č, ć, ž). Podrazumevani fontovi u PDF alatu koji platforma koristi ih ne podržavaju — bez ugrađenog fonta, ta slova bi u PDF-u nestajala ili se pogrešno prikazivala.

## Gde se sve ovo vidi u administraciji

Početna stranica poslovnih izveštaja (`/admin/poslovni-izvestaji`) prikazuje svih pet tipova perioda uživo, jasno obeleženih kao takvi. Svaki tip ima svoju istoriju (`/admin/poslovni-izvestaji/istorija/:tip`), a svaki sačuvan period svoju stranicu detalja sa punom raspodelom po kategorijama i dugmetom za PDF. U istoriji se tabela može sortirati klikom na zaglavlje kolone (period, broj i prihod termina, porudžbina i paketa); kolona „Ukupan prihod“ je izračunata pa nije sortabilna. Isto važi i za istoriju logova.

## Vaučeri u izveštaju

Vaučer je plaćena stvar, ne popust. Zato:

- Novac od vaučera se računa **u trenutku izdavanja** (polje `amountPaid`, otkazani se ne računaju) i ulazi u ukupan prihod kao poseban red „Vaučeri“. Termin plaćen vaučerom nosi samo doplatu klijenta, pa nema duplog brojanja.
- Iskorišćenja vaučera **ne ulaze** u „dati popust“ kuponima niti u popuste paketa; paketi plaćeni vaučerom imaju zaseban iznos „pokriveno vaučerom“ (`voucherCovered`).
- Blok „Vaučeri“ prikazuje izdate, uplaćeno i iskorišćenu vrednost; vidi se u pregledu, emailu i PDF-u. Ako je modul kupona isključen, vaučeri se ne računaju u ukupno.

## Analitika (uživo, sa grafikonima)

Stranica `/admin/poslovni-izvestaji/analitika` (ista dozvola kao ostali izveštaji, `view_business_reports`) je zasebna od sačuvanih izveštaja: **ništa se ne čuva**, brojke se računaju uživo za izabrani period (30 dana, 90 dana, tekući mesec, 6 ili 12 meseci) i svaka je uporedena sa prethodnim periodom iste dužine (▲/▼ procenat; za otkazivanja je pad dobar, pa je zelen).

Fokus je na **statusu**, tj. šta je urađeno, šta je tek zakazano i šta je izgubljeno:

- **Termini i usluge** — završeno / zakazano (na čekanju + potvrđeno) / otkazano / odbijeno / nije došao; kroz vreme, po usluzi (složeni stubići + tabela sa udelom izgubljenih), izgubljena vrednost po cenovniku, ko otkazuje i odbija (klijent, admin, terapeut, sistem), popunjenost po danu u nedelji i po satu.
- **Paketi** — aktivni / iskorišćeni / istekli / otkazani, po paketu uz iskorišćenost seansi i naplaćeno bez otkazanih.
- **Prodavnica i artikli** — završeno (završeno + isporučeno) / u toku / otkazano / vraćeno i refundirano; po artiklu u komadima, sa prihodom završenih.
- **Kuponi** — iskorišćenja i dat popust kroz vreme, gde se koriste (termini, paketi, porudžbine), poreklo (ručni, točak, vaučer), najčešći kodovi i koliko je iskorišćenja vraćeno zbog otkazivanja.

Vremenske granice i grupisanje po danu ili mesecu računaju se u poslovnoj vremenskoj zoni. Termini se broje po danu termina, porudžbine i paketi po danu kreiranja, a kuponi po danu korišćenja. Sekcije isključenih modula (booking, shop, kuponi) se ne računaju i ne prikazuju.

Slojevi: agregacije su u `business-analytics.repository.js`, orkestracija, poređenje i grupisanje statusa u `business-analytics.service.js`, a formatiranje i konfiguracija grafikona u `business-analytics.presenter.js`. Grafikoni koriste Chart.js (`src/public/js/chart.umd.min.js`) preko komponente `views/admin/components/chart.ejs`.

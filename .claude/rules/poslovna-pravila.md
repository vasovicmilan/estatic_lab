---
paths:
  - "src/services/**"
  - "src/models/**"
  - "src/repositories/**"
  - "src/events/**"
  - "src/jobs/**"
---
# Poslovna pravila koja se lako pokvare

Ne menjaj ih bez pitanja.

## Zakazivanje
- Termin bez terapeuta **zauzima mesto**: prima se samo dok ima dovoljno slobodnih terapeuta (`src/utils/unassigned-capacity.util.js`). Terapeuta bira admin.
- Upis vremena termina ide kroz `runWithScheduleLock`, uz proveru zauzetosti pod tim zaključavanjem.
- Pomeranje termina: klijent i dodeljeni terapeut dobijaju mejl (terapeut ne, ako je pomerio sam). Podsetnici se resetuju za novo vreme.

## Provizija partnera za porudžbinu
- Priznaje se **samo kad je porudžbina „Završeno“** (odluka vlasnika). „Dostavljeno“ nije dovoljno; u svim ranijim statusima provizija čeka, koliko god porudžbina bila stara.
- Dostavljena porudžbina se sama završava posle roka iz podešavanja (`orderCommissionGraceDays`, podrazumevano 14 dana od dostave), pa se tada priznaje i provizija.
- Otkazano, vraćeno ili refundirano: stornira se, i kada je već priznata. Ako je i isplaćena, minus se odbija od sledeće zarade.
- Ponovo otvorena porudžbina vraća storniranu proviziju na čekanje.

## Uplate i vraćanje robe
- Novac se upisuje samo kroz `payment.service.js`: `paidAmount` na dokumentu i stavka u `payments` idu u istoj transakciji. Unos se stornira, ne briše i ne menja.
- `paidAmount` bez vrednosti znači zapis stariji od evidencije: završen se računa kao plaćen. Novi zapis uvek počinje od 0.
- Isporučena porudžbina se sama završava posle roka za vraćanje. Uplata se pri tome ne izmišlja.
- Prihod prodavnice ide na dan završetka, umanjen za vraćenu robu. „Naplaćeno“ i „Očekivano“ su odvojeni od prihoda.
- Kartica se nudi samo kad je uključena u podešavanjima.

## Recenzije
- Molba ide svakom klijentu isto, bez nagrade i bez biranja zadovoljnih, najviše jednom u 90 dana.

## Isplate
- Zahtev se odobrava i isplaćuje samo dok ga zarada pokriva. Važi i za partnere i za zaposlene.

## Nalozi
- Neaktivan nalog nije isto što i suspendovan: neaktivan se sam aktivira prijavom, suspendovan je blokiran.
- Admin ne može sebi da promeni rolu, status, niti da obriše ili anonimizuje svoj nalog. Anonimizovan nalog se ne vraća u upotrebu.
- Privremeni 2FA token ne sme da otvori nijednu API rutu.
- Gost može da naruči i zakaže bez prezimena; pri registraciji je prezime obavezno.

## Događaji i cron
- Događaj se emituje tek posle potvrđenog upisa, a greška u listeneru ne sme da obori glavnu radnju.
- Obrada novca u listeneru i noćnom zadatku mora da bude bezbedna za ponavljanje.

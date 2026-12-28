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
- Priznaje se odmah kad je „Završeno“, ili automatski kad od **dostave** prođe rok iz podešavanja (`orderCommissionGraceDays`, podrazumevano 14 dana). U statusima na čekanju, u obradi i poslato čeka, koliko god porudžbina bila stara.
- Otkazano, vraćeno ili refundirano: stornira se, i kada je već priznata. Ako je i isplaćena, minus se odbija od sledeće zarade.
- Ponovo otvorena porudžbina vraća storniranu proviziju na čekanje.

## Isplate
- Zahtev se odobrava i isplaćuje samo dok ga zarada pokriva. Važi i za partnere i za zaposlene.

## Nalozi
- Neaktivan nalog nije isto što i suspendovan: neaktivan se sam aktivira prijavom, suspendovan je blokiran.
- Privremeni 2FA token ne sme da otvori nijednu API rutu.
- Gost može da naruči i zakaže bez prezimena; pri registraciji je prezime obavezno.

## Događaji i cron
- Događaj se emituje tek posle potvrđenog upisa, a greška u listeneru ne sme da obori glavnu radnju.
- Obrada novca u listeneru i noćnom zadatku mora da bude bezbedna za ponavljanje.

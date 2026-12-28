---
paths:
  - "test/**"
---
# Testovi

- `test/unit`: jedna funkcija, zavisnosti zamenjene. Baza ne postoji.
- `test/integration`: pravi HTTP zahtevi nad MongoDB u memoriji. **Ovde vredi najviše ulagati**: ozbiljne greške su nađene na spojevima modula, dok su unit testovi prolazili.
- `test/e2e`: Playwright, samo glavni tokovi.

## Pravila
- Pre pisanja pogledaj `test/helpers/` i `test/integration/setup/` i koristi postojeće pomoćne funkcije.
- Test za grešku mora da padne na starom kodu. Proveri to pre ispravke.
- Listener koji testiraš uvezi u test, jer ga `src/app.js` ne učitava. On radi posle odgovora, pa rezultat čekaj sa `waitFor`, ne fiksnom pauzom.
- Za novac, zalihe i termine pokrij i istovremene zahteve (`Promise.all`), ponovljen događaj i odbijen pristup.
- Test ne sme da zavisi od doba dana, vremenske zone računara ni redosleda.
- Pad zbog zauzetog porta (MongoDB u memoriji) je slučajan: ponovi taj fajl i reci to.
- Kad se broj testova promeni, ažuriraj ga u `docs/sr/12-testiranje.md` i `docs/en/12-testing.md`.

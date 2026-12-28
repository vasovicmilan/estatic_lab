---
paths:
  - "src/views/**"
  - "src/presenters/**"
  - "src/assets/**"
  - "src/public/**"
  - "src/services/email.service.js"
---
# Prikaz i mejlovi

- Admin liste, detalji i forme koriste zajedničke `_list`, `_details` i `_form`, a sadržaj im daje presenter. Ne pravi posebnu stranu ako to može presenter.
- Forma posle greške vraća sve što je korisnik uneo. Čuvanje bez promene ne sme ništa da izgubi (datum, ciljanje, izbor).
- Svaka forma koja menja podatke nosi CSRF token.
- Bez novih spoljnih domena i skripti bez pitanja (`src/config/helmet.config.js`).
- Generisani CSS se ne menja ručno: menjaš izvor, pa `npm run build:css`. Nova ikonica traži `npm run build:icons`.

## Mejlovi
- Šabloni su u `src/views/emails/`. `infoRow` sam čisti tekst, pa ga ne čisti dvaput. Svaki drugi unos korisnika čisti sa `escapeHtml`.
- Slanje je u `src/services/email.service.js`, a poziv u `src/events/listeners/email.listener.js`.
- Nov mejl dobija test: pravi primalac, tačan sadržaj, bez `undefined`, i slučaj kad ne sme da se pošalje.

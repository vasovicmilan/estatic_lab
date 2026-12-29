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

## Tabovi i koraci
- Duga admin forma ide u korake: `applyFormSteps` (`src/utils/form-steps.util.js`).
- Detalji u adminu sa više od 6 kartica idu u tabove: `buildDetailTabs` (`src/presenters/admin/detail-tabs.presenter.js`). Kartica bez `tab` je uvek vidljiva, a to su samo status i iznosi.
- Tabovi unutar jedne strane: komponenta `page-tabs-nav.ejs` i skripta `page-tabs.js`. Kada strana ima više formi, dodaj `data-warn-unsaved`.
- Koraci kupovine i zakazivanja: `checkout-progress.ejs` i `booking-progress.ejs`.
- Izgled tabova je svuda isti: klasa `analytics-tabs`. `nav-pills` je samo za izbor perioda i meni portala.
- Meni portala na telefonu prikazuje najviše pet stavki uz „Više“: ređe korišćena stavka dobija `more: true` (`user-tabs.ejs`, `employee-tabs.ejs`).

## Boje
- Boje su u `src/public/css/variables.css`; ne upisuj hex u druge fajlove. Osnovne boje postoje i u `src/assets/scss/custom-bootstrap.scss`, pa menjaj oba mesta.
- Kontrast: 4,5:1 za tekst, 3:1 za krupan tekst, ikonice, ivice polja i okvir fokusa. Čuva ga `test/unit/config/color-contrast.test.js`.
- `--bs-warning` je samo pozadina za taman tekst; tekst boje mesinga je `.text-warning` (`--brass-text`). Ivica polja je `--input-border`, a `--bs-border-color` je samo za kartice i linije.
- Boja nije jedini znak: uz nju ide tekst ili ikonica. Ne bledi tekst sa `opacity-*`.
- Grafikoni uzimaju `COLORS` i `CATEGORY_COLORS` iz `src/presenters/shared/analytics.presenter.js`. Redosled je proveren za daltoniste, ne menjaj ga.

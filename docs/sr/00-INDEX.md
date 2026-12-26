# Estetik Lab — Indeks Dokumentacije

Ova dokumentacija je podeljena na fokusirane fajlove, gde svaki pokriva jednu oblast poslovanja od početka do kraja: šta radi, zašto je tako osmišljeno, i kako se delovi uklapaju. Pogledajte indeks ispod da pronađete pravi fajl za ono što vam je potrebno.

| Fajl | Pokriva |
|---|---|
| `01-korisnici-role-dozvole.md` | Tipovi naloga, role, model dozvola, zaštita pri unapređenju |
| `02-usluge-zakazivanje-termini.md` | Katalog usluga, proces zakazivanja, životni ciklus termina |
| `03-paketi-i-kupovine.md` | Paketi sa više seansi, kako se prodaju, kako se seanse troše |
| `04-prodavnica-proizvodi-porudzbine.md` | Katalog proizvoda, korpa, plaćanje, životni ciklus porudžbine |
| `05-kuponi-i-popusti.md` | Kodovi za popust, kako se primenjuju, na šta mogu biti ograničeni |
| `06-partnerski-program.md` | Kompletan partnerski program: praćenje referala, pripisivanje, provizija, isplata |
| `07-naknade-zaposlenih.md` | Zaposleni na platu vs. na proviziju, kako se provizija računa, uključujući seanse iskorišćene iz paketa |
| `08-isplate-i-stanja.md` | Kako se računa stanje za isplatu i kako novac zaista prelazi ruke |
| `09-admin-operacije.md` | Šta administratori mogu da vide i rade na platformi |
| `10-logovi-i-revizija.md` | Operativna vidljivost i odgovornost — ko je šta uradio, i izveštaji o stanju sajta |
| `11-eksterne-integracije.md` | Dvosmerna sinhronizacija sa Google Calendar-om (kalendar po zaposlenom) i SrediMe pijacom za zakazivanje |
| `12-testiranje.md` | Tri sloja testova (jedinični, integracioni, E2E), šta svaki pokriva, kako se pokreću, i obrasci/zamke otkriveni pri pisanju E2E testova |
| `13-poslovni-izvestaji.md` | Poslovni izveštaji (zakazivanja, prodavnica, paketi, provizije, kuponi) — tekući period uživo naspram sačuvane istorije, automatsko i ručno generisanje, email i PDF |
| `14-integritet-podataka-i-brisanje.md` | Šta se dešava pri brisanju bilo kog zapisa — kada se blokira, kada se automatski čisti iz povezanih zapisa, i kada se namerno ne dira jer je prikazni sloj već otporan na obrisanu referencu |
| `15-api-v1-referenca.md` | JSON API (`/api/v1`) — autentikacija (JWT), autorizacija, oblik odgovora, i kompletan spisak ruta po resursu, sa potrebnom dozvolom za svaku |
| `16-modularni-feature-flagovi.md` | `ENABLED_MODULES` env promenljiva — kako se blog/shop/booking/club mogu nezavisno uključiti/isključiti po klijentu, izvedeni flagovi (kuponi/partneri/zaposleni/vaučeri/tim), i šta još nije gejtovano |
| `17-bekapi.md` | Dnevni lokalni bekap baze i uploadovanih slika/videa — šta je pokriveno, podešavanje servera (`mongodump`/cron), uputstvo za vraćanje, i šta još nedostaje (kopije van servera) |
| `18-marketing-seo-blog-newsletter.md` | Marketing: SEO (meta, strukturirani podaci, sitemap, robots), AI optimizacija (`llms.txt`), blog i newsletter kampanje, automatski mejlovi, ograničenja |
| `19-video-uputstva.md` | Video uputstva na `/uputstva`: snimanje, titlovi, objavljivanje, pristup po ulogama, `npm run tutorials:all` |
| `20-tocak-materijali-vizitka-eur.md` | Više točkova sreće i leadovi, materijali za preuzimanje, javna vizitka zaposlenog (vCard, QR), cene u evrima |
| `21-claude-asistent-pristup.md` | Claude kao asistent: API tokeni, rola, allowlist ruta, prinudni nacrti, opoziv, pauza, revizija, uvođenje |
| `22-otpornost-na-napade.md` | Otpornost na botnet napade: sesije samo kad zatreba (flash, CSRF), limiter pre sesije, keš sitemap-a, limit tela zahteva, provera posle deploy-a |
| `23-klub-clanstvo.md` | Modul `club`: planovi članstva, kartice, uplate i dolasci, događaji i termini, prava trenera, javna strana |

Svaki fajl je samostalan — nije potrebno da ih čitate po redosledu, iako `06` (partnerski program) koristi pojmove iz `03`, `05` i `07`, `11` se nadovezuje na životni ciklus termina opisan u `02`, a `14` (brisanje) najviše koristi ako već poznajete entitete opisane u `02`, `03` i `04`.
# Spec: de publieke website binnenzak.be

- **Status:** Concept, ter review (privacy-reviewer en PO) bij [#110](https://github.com/TimVanOnckelen/binnenzak/issues/110).
- **Gebruikt door:** `apps/site/` (#110), de site-guard in CI (#110), de hosting van de site (#110, `docs/hosting/bunny.md`) en de inhoud van de pagina's ([#111](https://github.com/TimVanOnckelen/binnenzak/issues/111)).
- **Bron van de beslissingen:** [ADR-0014](../adr/0014-publieke-website-aparte-statische-origin.md) (aanvaard op 2026-12-15), [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0010](../adr/0010-europese-leveranciers.md); B-06, B-07, B-09, B-10, B-12, B-13, B-18, B-23, B-29, B-31; Q-01; architectuur §3, §8, §10. Bij twijfel wint een aanvaarde ADR.
- **Afhankelijk van:** [#102](https://github.com/TimVanOnckelen/binnenzak/issues/102) (register, DNS van de apex, uitzondering Let's Encrypt) vóór de livegang. De bouw en de CI kunnen er los van gebeuren.

## 0. Samenvatting

- `binnenzak.be` is een **statische site op een eigen origin**, los van `app.binnenzak.be`. `www.binnenzak.be` stuurt met een 301 door naar de apex.
- **Geen JavaScript, geen cookies, geen opslag in de browser, geen service worker, geen formulieren, geen embeds, geen analytics** (ook geen anonieme telling), **geen externe bronnen.** Contact gaat via één `mailto:`-link.
- Handgeschreven HTML en CSS in `apps/site/`, gebundeld met de **bestaande Vite** (multi-page build). Geen CMS, geen static site generator, geen nieuwe dependency.
- Eén CSS-bestand met de tokens en het zelf gehoste lettertype uit `@binnenzak/ui` (B-31).
- De CSP is die van ADR-0014, met `script-src 'none'` (de site heeft geen JavaScript; ADR-0014 laat dat uitdrukkelijk toe).
- Elke belofte op de site heeft een bron (ADR of beslissing). Bedragen komen pas online als Q-01 beslist is (#111, #33).
- Een site-guard in CI bewaakt de bron, de build en het headersbestand. Na elke deploy controleert CI de live headers en het netwerkverkeer.

## 1. Doelgroepen

| Code | Doelgroep | Wat ze komen zoeken |
|---|---|---|
| **BG** | Begeleiders in de jeugdhulp en de gehandicaptenzorg | Wat is dit, mag ik het gebruiken, waar staat mijn plan, hoe begin ik? |
| **IT** | IT-dienst van een voorziening | Domeinen, headers, Microsoft 365-koppeling, hoe het zelf nakijken |
| **DPO** | Functionaris voor gegevensbescherming | Welke gegevens, welke leveranciers, DPIA-bouwsteen, verwerkersovereenkomst |
| **DIR** | Directie of coördinator | Wat kost het, hoe start een organisatie, pilot |

## 2. Sitemap

Platte `.html`-bestanden in de root van de site, geen mappen per pagina. Waarom: of de Storage Zone van Bunny voor `/map/` automatisch `/map/index.html` geeft, is niet bevestigd (§11). Met platte bestanden hangt geen enkele link daarvan af.

| Pad | Titel (`<title>`) | Doelgroep | Kernboodschap | Inhoud in |
|---|---|---|---|---|
| `/` (`index.html`) | binnenzak: kleine tools die jouw gegevens bij jou laten | BG, DIR (en de ingang voor iedereen) | "Wat in je binnenzak zit, is van jou." Wat binnenzak en Gezinsplan zijn, voor wie, en hoe je begint. Volgt richting B (B-31): hero, app-familie, "Wie ziet wat?", blok voor IT en DPO, prijzen zonder bedragen, voettekst | #111 |
| `/begeleiders.html` | Voor begeleiders | BG | Wat je kan doen, waar je plan staat (op dit toestel of in de cloud van je organisatie, nooit bij ons), wat "gedeeld toestel" betekent, gratis beginnen zonder account | #111 |
| `/privacy.html` | Hoe binnenzak met gegevens omgaat | BG, DPO | De kern van ADR-0001 in gewone taal, plus **wat deze website zelf verwerkt** (§3.3) | #111 |
| `/it-en-dpo.html` | Voor IT en DPO | IT, DPO | "Nagaan in plaats van geloven": headers, netwerktab, broncode, leveranciers, de IT-handleiding Microsoft 365 | #111 |
| `/leveranciers.html` | Onze leveranciers | DPO, IT | Publieke versie van het leveranciersregister (B-45): per leverancier de entiteit en het land, waarvoor, welke gegevens en de stand van de toets in gewone taal. **Geen configuratiedetails** (sleutels, secrets, namen van zones of interne instellingen) | #111 |
| `/dpia.html` | Documenten voor je DPIA | DPO | De documenten uit #32, als statische bestanden op `binnenzak.be`. Zolang ze niet juridisch goedgekeurd zijn: "beschikbaar zodra ze juridisch goedgekeurd zijn"; de pagina zegt dat ze er nog niet zijn. Het contact via mail blijft (§6.4) | #111, #32 |
| `/prijzen.html` | Prijzen | DIR | Gratis voor de lokale versie (B-10), staffels voor organisaties (B-29), **zonder bedragen** tot Q-01 beslist is (§4.3) | #111, #33 |
| `/toegankelijkheid.html` | Toegankelijkheidsverklaring | iedereen | Doel (WCAG 2.2 AA, EN 301 549), hoe we het nagaan, eerlijke stand van zaken, contact (B-09, #29) | #29 |
| `/404.html` | Pagina niet gevonden | iedereen | Link naar de start | #110 |

Op elke pagina:

- **Kop:** logo (lokaal SVG), de navigatie naar de acht pagina's hierboven, en de knop "Open Gezinsplan" (`<a href="https://app.binnenzak.be/">`).
- **Voet:** het contactadres als `mailto:`-link (§6.4), de link naar de broncode zodra #8 dat toelaat (B-12), en een link naar `/privacy.html`.

**Bewust niet in de sitemap:** een contactformulier, een nieuwsbrief, een demo-aanvraag, een blog, een zoekfunctie, een taalwissel (§7), een loginknop anders dan de link naar de app.

**In #110** staan de pagina's als **bereikbare skeletten**: de juiste titel, de `h1`, de gedeelde kop en voet, en per sectie een kop met een korte plaatshoudertekst zonder beloftes. De echte teksten komen in #111.

## 3. Beloftes en hun bron

### 3.1 Regel

Een **belofte** is elke zin die zegt wat binnenzak wel of niet doet met gegevens, waar iets draait, of wat iets kost. Een belofte mag alleen op de site als ze **letterlijk** gedekt is door een bron hieronder. Een nieuwe belofte vraagt eerst een rij in deze tabel (via een PR op deze spec), daarna pas de tekst. Per pagina staat de tabel "zin → bron" in [`website-bronnen.md`](website-bronnen.md).

### 3.2 Toegelaten beloftes

| # | Belofte (kern, de tekst mag in gewone taal) | Bron | Pagina's |
|---|---|---|---|
| P1 | De inhoud van je plan verlaat je browser nooit richting onze servers. | ADR-0001 | `/`, `/begeleiders`, `/privacy` |
| P2 | Wij verwerken geen inhoud of dossiergegevens. **Nooit** "wij verwerken niets". | Architectuur §10, ADR-0014 punt 7 | `/privacy`, `/it-en-dpo` |
| P3 | Je plan staat op je toestel, of in de OneDrive/SharePoint (later Google Drive) van je organisatie. | ADR-0002, B-03 | `/begeleiders`, `/privacy` |
| P4 | De app praat rechtstreeks met de cloud van je organisatie, niet via ons. | ADR-0002 | `/it-en-dpo` |
| P5 | Op een gedeeld toestel blijft er niets achter; de organisatie zet dat aan. | ADR-0007, B-01 | `/begeleiders`, `/it-en-dpo` |
| P6 | Geen analytics en geen trackers, ook niet op deze website. | ADR-0001, ADR-0014 punt 2 | `/privacy`, `/it-en-dpo` |
| P7 | Onze hosting is Bunny.net (Slovenië), met de levering beperkt tot de EU/EER. De toets van Bunny.net (E1 tot E5) loopt nog en de tekst zegt dat. De site noemt Bunny.net niet "Europees" zonder dat voorbehoud. | ADR-0010, B-23, register | `/privacy`, `/it-en-dpo` |
| P8 | We houden een leveranciersregister bij, met de uitzonderingen (GitHub, Anthropic, npm, Let's Encrypt) en waarom. Een publieke versie, **zonder configuratiedetails**, staat op `/leveranciers.html` (B-45), vóór de repo publiek is (#8, B-12). De site linkt ernaar vanaf `/privacy` en `/it-en-dpo`. De site zegt "publiek register" alleen in een zin die naar `/leveranciers.html` linkt. De site zegt nooit zonder voorbehoud "we werken met Europese leveranciers" of "elke leverancier moet Europees zijn": dat is **onze regel** (ADR-0010), geen vaststelling, zolang het register ⏳ toont bij een leverancier die al in gebruik is (Bunny.net, Vimexx) of nog niet gekozen is (P15). | ADR-0010 (regel 1), register ([`leveranciers.md`](leveranciers.md)), B-12, B-45 | `/privacy`, `/it-en-dpo`, `/leveranciers` |
| P9 | Voor de licentie bewaren we alleen een code van de organisatie (tenant-ID) en een code per gebruiker (gebruikers-ID), geen namen of e-mailadressen. In gewone taal, zonder het jargon "pseudoniem", "tenant-ID" of "gebruikers-ID". Een verwerkersovereenkomst is nodig en wordt afgesloten vóór de licentie live gaat (de licentie-API gaat pas live na de volledige toets, `leveranciers.md`). | ADR-0005, architectuur §10, B-41 | `/`, `/privacy`, `/it-en-dpo`, `/dpia` |
| P10 | De gratis lokale versie is gratis, zonder account. Organisaties betalen. | B-10 | `/`, `/prijzen` |
| P11 | Er zijn drie prijsklassen naar het aantal actieve gebruikers: tot 25, tot 100 en tot 500 (op de site: "prijsklasse", niet "staffel"). | B-29, `licentietoken.md` | `/prijzen` |
| P12 | We willen de broncode openbaar maken onder de Functional Source License, **voorwaardelijk**: pas zodra #8 en de juridische controle van B-12 (en Q-05, de status van een vzw onder de FSL) dat toelaten. Nooit als vaststaand feit. | ADR-0009, B-12, Q-05 | `/it-en-dpo` |
| P13 | Je kan het zelf nagaan: de headers en de netwerktab tonen geen enkel extern verzoek. | ADR-0014 (gevolgen), architectuur §8.1 | `/it-en-dpo` |
| P14 | Een versleuteld bestand kan alleen geopend worden met je toestel of je passkey (of wachtwoordzin). Pas online na de onafhankelijke review van B-37. | ADR-0004, B-37 | `/begeleiders`, `/it-en-dpo` |
| P15 | Voor de mailbox (`hallo@`), de mails over de prijsklasse en de boekhouding is nog geen leverancier gekozen en getoetst. Er is nog geen verwerker; die verwerking start pas nadat de leverancier getoetst is, en de site gaat pas live als de mailprovider getoetst is (§6.4). Tot dan belooft de site niet dat ze Europees zijn. **Bijwerken** zodra de PO een van die leveranciers kiest. | ADR-0010 (regel 1 en 2), ADR-0013 punt 4, B-41, register | `/privacy`, `/it-en-dpo`, `/leveranciers` |
| P16 | `/leveranciers.html` noemt elke leverancier uit de tabellen van het register, met entiteit en land, waarvoor, welke gegevens en de stand van de toets ("getoetst", "toets loopt nog", "kandidaat, nog niet gekozen", "uitzondering"). Geen enkele leverancier staat als "getoetst" zolang E1 tot E5 niet allemaal ✅ zijn. **Geen configuratiedetails.** Bron is `leveranciers.md`; `inhoud.test.ts` faalt als een rij ontbreekt. | ADR-0010, register, B-45 | `/leveranciers` |

### 3.3 Wat deze website zelf verwerkt (verplicht op `/privacy.html`)

Eerlijk en volledig, volgens architectuur §10:

- Bunny.net levert de pagina's en ziet daarbij, zoals elke webserver, het IP-adres, de browser (user-agent) en het opgevraagde pad. De regel is dat de logging van de Pull Zone uit staat (B-23, `bunny.md` §6, §10); de Pull Zone van de site is nog niet ingesteld. De tekst zegt daarom "we zetten de logging uit, en de website gaat pas online als dat zo is", en het vinkje staat in de livegang-checklist (`bunny.md` §10.0). Pas de tekst aan op de tegenwoordige tijd zodra het bewijs er is. Of Bunny los daarvan operationele logs bijhoudt, is nog niet schriftelijk bevestigd (Q-03 vraag 4): de tekst zegt dat dan ook, tot het antwoord er is.
- Geen cookies, geen opslag in je browser, geen telling, geen formulieren.
- Wie mailt, geeft zijn e-mailadres en wat hij schrijft aan de mailbox van binnenzak (§6.4). De pagina vraagt uitdrukkelijk **geen gegevens van cliënten** te mailen.

### 3.4 Wat de site nooit belooft of zegt

- "Wij verwerken niets", "volledig anoniem", "100% veilig", "AVG-gecertificeerd" of een andere certificering die we niet hebben.
- Cijfers die we niet kunnen aantonen (aantal gebruikers, voorzieningen, tijdswinst). Een getuigenis alleen met schriftelijke toestemming en zonder herkenbare cliëntsituatie.
- Merknamen van methodieken (bv. Signs of Safety) zonder controle (B-18, Q-04).
- Apps die nog niet bestaan, met een verzonnen naam (B-31).
- Verwijzingen naar externe diensten als aanrader (geen "deel op LinkedIn", geen sociale-mediaknoppen).
- Namen of foto's van echte cliënten, begeleiders of medewerkers.

### 3.5 Bedragen (Q-01)

**Bedragen komen pas online als Q-01 beslist is** (ADR-0014 punt 7, #111, #33). Tot dan toont `/prijzen.html` alleen de uitleg (gratis, staffels zonder bedrag) en "vraag een offerte via mail". Zodra #33 gesloten is, komen de bedragen **letterlijk** uit dat issue, in een aparte PR. De site-guard faalt op een `€`-teken of het woord `EUR` in `prijzen.html` zolang de vlag `BEDRAGEN_TOEGELATEN` in de guard niet aan staat (§8.2, S13); die vlag zet je pas in de PR van #33.

## 4. Technische randvoorwaarden

### 4.1 Wat er niet in mag

| Verbod | Waarom | Afgedwongen door |
|---|---|---|
| JavaScript (`<script>`, `.js`/`.mjs` in de build, `on…`-attributen, `javascript:`-URL's) | Niet nodig voor statische pagina's; geen JS betekent geen opslag, geen telling en geen netwerkverkeer vanuit de pagina | CSP `script-src 'none'`, site-guard S5, S6 |
| Cookies, `localStorage`, `sessionStorage`, IndexedDB, Cache Storage, service worker | ADR-0014 punt 1 | Geen JS, site-guard S10, geen `Set-Cookie` in de headers (H4) |
| Formulieren en invoervelden (`<form>`, `<input>`, `<textarea>`, `<select>`, `formaction`) | ADR-0014 punt 3; een formulier is verwerking van persoonsgegevens | CSP `form-action 'none'`, site-guard S3 |
| Embeds: `<iframe>`, `<embed>`, `<object>`, `<frame>`, `<portal>`, `<video>`/`<audio>` met externe bron | ADR-0014 punt 3 | CSP `default-src 'none'`, `object-src 'none'`, site-guard S4 |
| Externe bronnen: afbeeldingen, lettertypes, CSS, `@import`, `url()`, `srcset`, `poster`, `<link rel=preconnect/dns-prefetch/prefetch/preload>` naar een andere host | ADR-0001, ADR-0014 | CSP, site-guard S1, S2, S7 |
| Inline stijlen: `style`-attribuut, `<style>`-blok | CSP `style-src 'self'` (zonder `'unsafe-inline'`) | CSP, site-guard S8 |
| Inline SVG met `<style>` of `style=` | Idem | site-guard S8 |
| Analytics en trackers (bv. Google Analytics/Tag Manager, Matomo, Plausible, Hotjar, Clarity, Meta Pixel, Umami, Cloudflare Web Analytics), ook als "anoniem" | ADR-0014 punt 2 | site-guard S9 (plus S1: elk extern domein faalt al) |
| `<base>`, `<meta http-equiv="refresh">` naar een andere host, `<meta http-equiv="set-cookie">` | Omleiding en cookies buiten de headers om | site-guard S11 |
| `data:`-URL's voor lettertypes | `font-src 'self'` blokkeert ze; Vite mag niets inlinen | `build.assetsInlineLimit: 0`, site-guard S12 |

### 4.2 Wat er wel mag

- `<a href>` naar: een pad op de eigen site (relatief of absoluut `/…`), `https://app.binnenzak.be/…`, één `mailto:`-adres (§6.4), en later de broncode (#8). Andere externe links alleen na een PR op deze spec.
- `<img src>` naar een lokaal bestand (SVG, PNG, WebP), met een `alt`-tekst (leeg `alt=""` voor decoratie).
- Een `<a href>` naar een lokaal downloadbestand (PDF uit #32, `/documenten/…`).
- `data:` in `img-src` (staat in de CSP van ADR-0014), al gebruikt de bron het niet.

### 4.3 HTML-skelet van elke pagina

```html
<!doctype html>
<html lang="nl-BE">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>… | binnenzak</title>
  <meta name="description" content="…">
  <meta name="referrer" content="no-referrer">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/src/site.css">   <!-- Vite maakt er /assets/site-<hash>.css van -->
</head>
<body>
  <a class="sprong" href="#inhoud">Naar de inhoud</a>
  <!-- deel:kop -->
  <main id="inhoud" tabindex="-1">
    <h1>…</h1>
    …
  </main>
  <!-- deel:voet -->
</body>
</html>
```

- **Geen meta-CSP in de HTML.** Anders dan bij de app (een tweede laag tegen een vergeten Edge Rule) laadt de site geen script en maakt ze geen verbinding; de guard controleert de build statisch (S1 tot S12). Een meta-CSP zou bovendien een tweede bron zijn die kan afwijken van het headersbestand. *(Keuze van de architect; een reviewer mag dit omdraaien, het kost alleen een plugin zoals `cspMeta` in de app.)*
- `<!-- deel:kop -->` en `<!-- deel:voet -->` vervangt een kleine Vite-plugin (`transformIndexHtml`, in `apps/site/vite.config.ts`) door `apps/site/delen/kop.html` en `voet.html`. De plugin zet `aria-current="page"` op de navigatielink van de huidige pagina. Een onbekende of ontbrekende plaatshouder laat de build falen.

### 4.4 Build

- `apps/site/package.json`: `"build": "vite build"`. `npm run build` in de root bouwt alle workspaces, dus ook de site.
- Uitvoer in **`apps/site/dist/`** (genegeerd door `.gitignore`), apart van de `dist/` van de app in de root.
- Vite-instellingen: `build.rollupOptions.input` = alle pagina's uit §2; `build.assetsInlineLimit: 0`; `build.modulePreload: false`; `build.emptyOutDir: true`; `base: '/'`.
- CSS: `apps/site/src/site.css` importeert `@binnenzak/ui/fonts.css` en `@binnenzak/ui/tokens.css` (nieuwe `exports` in `packages/ui/package.json`) en daarna de eigen stijlen. Vite bundelt dat tot één CSS-bestand met de woff2-bestanden van Atkinson Hyperlegible Next ernaast (B-31).
- De build is reproduceerbaar (de bestaande job `reproduceerbaar` neemt `apps/site/dist/` mee).

### 4.5 HTTP-headers

Enige bron: **`hosting/site-security-headers.json`**, hetzelfde schema als `hosting/security-headers.json` (gevalideerd door `valideerSecurityHeaders`).

| Header | Waarde |
|---|---|
| `Content-Security-Policy` | `default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'` |
| `Strict-Transport-Security` | `max-age=31536000` (zonder `includeSubDomains` en `preload`, zoals de app: `bunny.md` §9) |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `no-referrer` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |

De zes security-headers na de CSP zijn **gelijk aan die van de app** (ADR-0014 punt 3); een test vergelijkt beide bestanden. Geen `cache`-sleutel: de Pull Zone van de site krijgt, zoals de app, een cachetijd van 5 minuten.

**Regels voor "niet ruimer dan ADR-0014"** (site-guard H1 tot H5):

- H1: elke directive uit de CSP van ADR-0014 staat erin.
- H2: per directive is de bronlijst gelijk aan of een deelverzameling van die uit ADR-0014. `'none'` is altijd toegestaan. Een directive die niet in ADR-0014 staat, wordt vergeleken met `default-src` van ADR-0014 (`'none'`), dus mag alleen `'none'` zijn. Nooit `'unsafe-inline'`, `'unsafe-eval'`, `'unsafe-hashes'`, `'strict-dynamic'`, `*`, een schema (`https:`) of een host.
- H3: geen `report-uri` of `report-to` (zou een extern eindpunt zijn).
- H4: geen `Set-Cookie`, `Access-Control-Allow-*`, `Clear-Site-Data` of `Content-Security-Policy-Report-Only`.
- H5: de zes andere security-headers zijn aanwezig en identiek aan `hosting/security-headers.json`.

De referentie-CSP van ADR-0014 staat als constante in de guard. Een test controleert dat die tekst letterlijk in het ADR-bestand staat, zodat een tikfout in de constante opvalt.

### 4.6 Hosting (samenvatting, details in `docs/hosting/bunny.md` §10)

- Een **aparte Storage Zone en Pull Zone** bij Bunny.net (B-23), bv. `binnenzak-site` / `binnenzak-site.b-cdn.net`. Routingfilter **alleen EU/EER**, logging **uit**, permanente logopslag uit, Bunny Optimizer uit, Force SSL aan.
- Hostnamen: `binnenzak.be` en `www.binnenzak.be`, elk met een certificaat van Let's Encrypt via Bunny (uitzondering uit te breiden door de PO, #102).
- `www.binnenzak.be` → **301** naar `https://binnenzak.be` + hetzelfde pad, met een Edge Rule *Redirect* in dezelfde Pull Zone. Geen derde dienst, geen redirect bij de registrar.
- De security-headers als Edge Rules, letterlijk uit `hosting/site-security-headers.json`.
- DNS van de apex volgt #102 (ALIAS/flattening bij Vimexx, of een andere EU-oplossing uit het register). **Geen livegang op `binnenzak.be` zonder die beslissing.**
- Deploy: `.github/workflows/deploy-site.yml`, alleen vanaf `main`, alleen als de repo-variabele `BUNNY_SITE_LIVEGANG_KLAAR` exact `ja` is, met het secret `BUNNY_SITE_STORAGE_PASSWORD` als environment-secret van de environment `site-production` (beperkt tot `main`). Dat wachtwoord kan alleen uploaden naar die ene Storage Zone.

## 5. Formaten en schema's

| Bestand | Formaat |
|---|---|
| `apps/site/*.html` | HTML5, UTF-8, LF, één pagina per bestand, skelet uit §4.3 |
| `apps/site/delen/{kop,voet}.html` | HTML-fragment, zonder `<html>`/`<body>`, zelfde regels als de pagina's |
| `apps/site/src/site.css` | CSS, alleen lokale `@import` en `url()` |
| `apps/site/public/` | Statische bestanden die 1-op-1 meegaan: `favicon.svg`, illustraties (SVG), later de PDF's uit #32 in `public/documenten/` |
| `hosting/site-security-headers.json` | `{ "$comment": string, "headers": { [naam]: string } }`, zie `scripts/security-headers.mjs` |
| Uitvoer van de site-guard | Eén regel per overtreding: `<pad>:<regel>  <code>` (bv. `apps/site/dist/privacy.html:14  S3`), plus een samenvattende regel. Nooit de inhoud van de regel, nooit een host uit een `mailto:` of een andere tekst |

Codes van de site-guard: zie §8.2.

## 6. Inhoud, taal en onderhoud

### 6.1 Taal (B-07)

- Alles in `nl-BE`, Vlaamse terminologie (jeugdhulp, VAPH, voorziening, begeleider). `lang="nl-BE"` op `<html>`. Datums voluit in het Nederlands (bv. "15 december 2026").
- **Later een vertaling:** een map per taal (`apps/site/fr/…`, met `lang="fr-BE"`), elk met dezelfde paden, en `<link rel="alternate" hreflang>` plus een gewone link naar de andere taal. Geen taalherkenning, geen redirect op basis van de browser, geen JS. Dat is "vertaalbaar" in de zin van B-07 voor een statische site: de app gebruikt vertaalbestanden, de site een map per taal. Nu niet gebouwd.

### 6.2 Toegankelijkheid (B-09: WCAG 2.2 AA)

- Een sprongkoppeling "Naar de inhoud" als eerste focusbaar element, zichtbaar bij focus.
- Eén `h1` per pagina, koppen zonder sprongen (`h2` na `h1`, …). `header`, `nav` (met `aria-label="Hoofdmenu"`), `main`, `footer`.
- `aria-current="page"` in de navigatie. Zichtbare focus op elke link (tokens).
- Contrast uit de tokens van `@binnenzak/ui` (tokens.test.ts bewaakt 4,5:1), ook in het donkere thema (`prefers-color-scheme`). Het donkere IT-blok (B-31) gebruikt alleen tokenkleuren met bewezen contrast.
- Afbeeldingen met een `alt`; de jas-illustratie is decoratief (`alt=""`) als de kop de boodschap draagt.
- Links met een betekenisvolle tekst; een `mailto:`-link zegt dat ze je mailprogramma opent. Een downloadlink vermeldt soort en grootte ("PDF, 120 kB").
- `prefers-reduced-motion`: geen animaties nodig; als er een overgang is, staat ze uit bij die voorkeur.
- Geen tekst in afbeeldingen.

### 6.3 Toestellen (B-06)

- Leesbaar en bruikbaar **vanaf 360 px** breed zonder horizontaal scrollen; reflow tot **320 px** (WCAG 1.4.10).
- **200% tekstgrootte** zonder verlies van inhoud of overlap (WCAG 1.4.4): alles in `rem`/`em`, geen vaste hoogtes op tekstblokken.
- Laptop met Edge/Chrome, Mac met **Safari**, iPad en smartphone. **Safari/WebKit wordt lokaal getest** (Playwright `PLAYWRIGHT_WEBKIT=1` of een echte Mac/iPhone), niet in CI: de download van WebKit voor Playwright komt van een CDN van Microsoft die niet in het register staat (zie `apps/gezinsplan/playwright.config.ts`). Het resultaat staat in de PR.

### 6.4 Contact (`mailto:`)

- Eén adres van de vorm `<rol>@binnenzak.be` (bv. `hallo@`), **geen persoonsnaam**. Het staat alleen in `delen/voet.html` (en eventueel op `/prijzen.html` voor een offerte).
- ⚠️ **Open (PO):** een mailbox op `binnenzak.be` vraagt een mailprovider die mails van bezoekers ontvangt (namen, e-mailadressen, wat ze schrijven). Die provider en de MX-records moeten **vóór de livegang** in het leveranciersregister staan en aan ADR-0010 voldoen (regel 1). Dat staat nog nergens. Tot dan blijft de poort van de deploy dicht (§4.6, `bunny.md` §10).
- Naast de link staat: "Stuur geen gegevens van cliënten per mail."

### 6.5 Onderhoud door één ontwikkelaar (B-13)

- Geen CMS, geen generator, geen eigen templatetaal: HTML-bestanden plus twee gedeelde fragmenten.
- Een nieuwe pagina = een HTML-bestand, een regel in `input` van `vite.config.ts`, een link in `delen/kop.html` en een rij in §2. De test `pages.test.ts` faalt als die vier niet overeenkomen.
- Geen nieuwe dependency. Alles draait op Vite, Vitest, Playwright, axe-core en jsdom die al in de repo staan.

## 7. Bewust niet (in #110)

- De echte teksten en de DPIA-documenten (#111, #32).
- Bedragen (Q-01, #33).
- Een vertaling (§6.1).
- Een zoekfunctie, een sitemap.xml, `robots.txt` met meer dan `User-agent: *` / `Allow: /` (optioneel; geen verwijzing naar een externe dienst).
- Open Graph-afbeeldingen of sociale metadata die externe platformen laten ophalen. Een `og:title` zonder afbeelding mag later, na een PR op deze spec.
- Een meta-CSP als tweede laag (§4.3).
- Automatisch aanmaken van Edge Rules of een cache-purge vanuit CI (vraagt een account-API-sleutel, register).
- Het verhuizen van de upload van de app naar het gedeelde uploadscript (§9).

## 8. Site-guard

### 8.1 Waar en wanneer

- `scripts/site-guard.mjs`, met `npm run guard:site` (bron, build en headersbestand). Draait in de job `controle` van `ci.yml` na de build, en in `deploy-site.yml` vóór de upload.
- **Bron:** `apps/site/*.html`, `apps/site/delen/*.html`, `apps/site/src/**`, `apps/site/public/**` (tekstbestanden).
- **Build:** alles in `apps/site/dist/`. Een lege of ontbrekende map is een configuratiefout (exit 2), net als bij de privacy-guard.
- **Headers:** `hosting/site-security-headers.json` (H1 tot H5, §4.5).
- De HTML wordt geparsed met **jsdom** (al een devDependency, met `includeNodeLocations` voor de regelnummers); jsdom laadt en voert niets uit (geen `runScripts`, geen `resources`). CSS en SVG met een tekstscan.
- De bestaande `privacy-guard` (bron) blijft ook over `apps/site/` lopen. Daarvoor komt `app.binnenzak.be` op de allowlist met soort `tekst` (alleen een link).

### 8.2 Controles

| Code | Faalt op | Bron | Build |
|---|---|---|---|
| S1 | Een externe URL (absoluut, protocol-relatief, of met `\\`) in een attribuut dat iets laadt: `src`, `srcset`, `poster`, `data`, `href` van `<link>`, `<use>`, `<image>`, `<script>`, `<area>`… Alleen `href` van `<a>` mag extern, en dan alleen `https:` of `mailto:` | ✅ | ✅ |
| S2 | In CSS: `@import` of `url()` met een externe URL of een `data:`-lettertype; `@font-face` met een externe `src` | ✅ | ✅ |
| S3 | `<form>`, `<input>`, `<textarea>`, `<select>`, of een `formaction`-attribuut | ✅ | ✅ |
| S4 | `<iframe>`, `<frame>`, `<embed>`, `<object>`, `<portal>`, `<applet>` | ✅ | ✅ |
| S5 | `<script>`, in welke vorm ook (ook met `src`, ook `type=module` of `importmap`) | ✅ | ✅ |
| S6 | Een `on…`-attribuut, een `javascript:`-URL, of een `.js`/`.mjs`/`.cjs`-bestand in de build | ✅ | ✅ |
| S7 | `<link rel>` met `preconnect`, `dns-prefetch`, `prefetch`, `prerender`, `preload`, `modulepreload` of `manifest` | ✅ | ✅ |
| S8 | Een `style`-attribuut of een `<style>`-blok, ook in SVG | ✅ | ✅ |
| S9 | Analytics- en trackerpatronen in attributen, CSS en bestandsnamen: `gtag`, `googletagmanager`, `google-analytics`, `_paq`, `matomo`, `plausible`, `hotjar`, `clarity`, `fbq`, `umami`, `cloudflareinsights`, `segment.`, `sendBeacon`. Niet in gewone tekst: `/privacy.html` mag zeggen "geen Google Analytics" | ✅ | ✅ |
| S10 | `document.cookie`, `localStorage`, `sessionStorage`, `indexedDB`, `caches.`, `serviceWorker` buiten tekstknopen (in attributen, CSS of een bestand dat geen HTML is) | ✅ | ✅ |
| S11 | `<base>`, `<meta http-equiv>` met `refresh`, `set-cookie` of `content-security-policy` | ✅ | ✅ |
| S12 | Een lettertype als `data:`-URL in CSS | ✅ | ✅ |
| S13 | `€` of `EUR` in `prijzen.html` zolang `BEDRAGEN_TOEGELATEN` uit staat (§3.5) | ✅ | ✅ |
| S14 | Een pagina zonder `<html lang="nl-BE">`, zonder sprongkoppeling als eerste link naar `#inhoud`, of zonder precies één `h1` | ✅ | ✅ |
| S15 | Een pagina uit §2 die in de build ontbreekt | – | ✅ |
| H1–H5 | Het headersbestand is ruimer dan ADR-0014 (§4.5) | headersbestand | – |

### 8.3 Foutmeldingen

- Alleen `pad:regel  code` en een samenvatting met het aantal overtredingen per code. **Nooit** de regel zelf, de waarde van een attribuut, een host uit een `mailto:`, een naam of een e-mailadres (ADR-0001, CLAUDE.md).
- Exitcodes zoals de privacy-guard: 0 geen overtredingen, 1 overtredingen, 2 configuratiefout (ook: nul bestanden gescand, ongeldige JSON, onverwachte fout zonder stacktrace).

## 9. Foutgevallen

| Geval | Gedrag |
|---|---|
| Iemand voegt een `<script>`, `<form>`, inline stijl of externe bron toe | Site-guard rood in CI, met pad, regel en code. De deploy draait niet |
| Iemand verruimt de CSP in `hosting/site-security-headers.json` | Site-guard H1–H5 rood |
| Een Edge Rule ontbreekt of wijkt af | `controle-live` van `deploy-site.yml` rood (de upload is wel gebeurd). Herstel de Edge Rule; de CSP van de site heeft geen tweede laag (§4.3), maar zonder JS en zonder externe bronnen in de build is er niets om tegen te houden |
| Een pagina laadt live toch iets buiten de eigen host (bv. een proxy of optimizer van Bunny die iets injecteert) | Live netwerkcheck rood. Zet `BUNNY_SITE_LIVEGANG_KLAAR` op `nee` en zoek de oorzaak (Bunny Optimizer moet uit staan) |
| `www.binnenzak.be` geeft geen 301 of verwijst naar een ander adres | Live redirectcheck rood |
| De logging van de Pull Zone wordt weer aangezet of de routingfilter verandert | Zet `BUNNY_SITE_LIVEGANG_KLAAR` meteen op `nee` (zoals bij de app) |
| Een pagina wordt verwijderd uit de bron | De upload verwijdert niets: de oude pagina blijft live tot ze manueel uit de Storage Zone gewist is (`bunny.md` §10, rollback) |
| De build geeft onverwacht een `.js`-bestand (bv. door een Vite-update) | Site-guard S6 rood |
| De apex heeft nog geen DNS (#102) | `controle-live` test het Bunny-domein (`SITE_URL`); de criteria over `https://binnenzak.be` blijven open tot na de livegang |
| Een onbekende `<!-- deel:… -->`-plaatshouder | Build faalt |

## 10. Beveiligingsoverwegingen

- **Geen JS = geen XSS-oppervlak en geen exfiltratie.** `script-src 'none'` en `connect-src 'none'` maken dat ook afdwingbaar in de browser, niet alleen in de bron.
- **Clickjacking:** `frame-ancestors 'none'` en `X-Frame-Options: DENY`.
- **Referrer:** `no-referrer` (header en meta), zodat een klik naar de app of een externe link niet meldt van welke pagina hij komt.
- **Origin-scheiding:** de site deelt geen origin met de app. Een fout op de site raakt de opslag van de app niet, en de CORS-lijst van de licentie-API bevat `binnenzak.be` **niet**.
- **Supply chain:** geen nieuwe dependency. De upload gebruikt `curl` en een wachtwoord dat alleen de Storage Zone van de site kan schrijven, niet de API-sleutel van het account. Het wachtwoord is een environment-secret van `site-production`, beperkt tot `main`.
- **Bunny als proxy:** Bunny Optimizer en elke optie die HTML of CSS herschrijft, staan uit. De live check vergelijkt de HTML van `/` met de build (SHA-256) en controleert dat er geen verzoek buiten de eigen host is.
- **HSTS** zonder `includeSubDomains`/`preload`: niet omkeerbaar op korte termijn (`bunny.md` §9). Let op: HSTS op de apex geldt alleen voor de apex.
- **Mailbox:** de enige plek waar persoonsgegevens van bezoekers binnenkomen. Provider en bewaartermijn moeten in het register (§6.4).
- **Downloads (#32):** PDF's zonder metadata met namen (gecontroleerd in #111), geen JavaScript in de PDF.

## 11. Wat we niet weten

- ⏳ Of de Storage Zone van Bunny `/map/` naar `/map/index.html` stuurt. Omzeild met platte `.html`-bestanden (§2).
- ⏳ Hoe Bunny een eigen 404-pagina toont (vermoedelijk een bestand `bunnycdn_errors/404.html` in de Storage Zone) en of de Edge Rules ook gelden op een 404. Na te kijken bij het instellen. Tot dan eist L2 op het foutpad dat de body onze eigen `dist/404.html` is (§12.3); zodra vaststaat dat de Edge Rules op een 404 gelden, komt `--fout-headers` erbij en is ook de CSP daar een eis.
- ⏳ Of een Edge Rule *Redirect* in Bunny een **301** kan geven (en niet alleen 302) en het pad kan behouden (`{{path}}`-variabele of gelijkaardig).
- ⏳ Of Vimexx een ALIAS/ANAME of CNAME-flattening voor de apex ondersteunt (#102).
- ⏳ Welke mailprovider de mailbox van `binnenzak.be` levert (§6.4).
- ⏳ Of Bunny operationele logs bijhoudt (Q-03 vraag 4); bepaalt de tekst in §3.3.

## 12. Testgevallen

### 12.1 Unit (Vitest)

| # | Test | Bestand |
|---|---|---|
| T1 | Per controle S1–S14 minstens één **negatieve fixture** waarop de guard faalt met de juiste code en het juiste regelnummer; per controle één positieve fixture die slaagt | `scripts/site-guard.test.mjs`, fixtures in `scripts/fixtures/site-guard/` |
| T2 | S1: `<img src="https://x.example.org/a.png">` faalt, `<img src="//cdn.example.org/a.png">` faalt, `<img src="\\cdn.example.org\a.png">` faalt, `<link rel=stylesheet href="https://…">` faalt, `<img srcset="a.png 1x, https://… 2x">` faalt; `<a href="https://app.binnenzak.be/">` en `<a href="mailto:hallo@binnenzak.be">` slagen; `<a href="javascript:…">` faalt (S6) | idem |
| T3 | S2: `@import url(https://fonts.googleapis.com/…)` faalt, `url(//x.org/a.woff2)` faalt, `src: url(data:font/woff2;…)` faalt (S12), `url(./a.woff2)` slaagt | idem |
| T4 | S9: `<img src="/p.gif?gtag=1">` faalt; de tekst "Wij gebruiken geen Google Analytics" in een `<p>` slaagt | idem |
| T5 | S10: `localStorage` in een `.css`-bestand of attribuut faalt; het woord "cookies" in een `<p>` slaagt | idem |
| T6 | Foutmelding: bevat alleen `pad:regel  code`; een fixture met `mailto:jan.peeters@voorbeeld.be` en een externe host toont in de uitvoer **niet** `jan`, `peeters`, `@` of de host | idem |
| T7 | Exitcode 2 bij een lege of ontbrekende `apps/site/dist/`, bij ongeldige JSON en bij een onverwachte fout | idem |
| T8 | H1–H5: een CSP met `script-src 'self' https://x.org`, `'unsafe-inline'`, een ontbrekende `frame-ancestors`, een extra `frame-src https://x.org`, `report-uri /r`, een header `Set-Cookie`, of een afwijkende `Referrer-Policy` faalt elk apart; het echte bestand slaagt | idem |
| T9 | De referentie-CSP in de guard staat letterlijk in `docs/adr/0014-…md` | idem |
| T10 | `hosting/site-security-headers.json` is geldig (`valideerSecurityHeaders`) en de zes niet-CSP-headers zijn gelijk aan `hosting/security-headers.json` | `apps/site/src/siteHeaders.test.ts` |
| T11 | De Edge Rules in `docs/hosting/bunny.md` §10 zijn een letterlijke kopie van `hosting/site-security-headers.json` (zoals `securityHeaders.test.ts` voor de app) | idem |
| T12 | `deploy-site.yml`: de upload-job heeft `if: github.ref == 'refs/heads/main' && vars.BUNNY_SITE_LIVEGANG_KLAAR == 'ja'`, `environment: site-production`, `permissions: contents: read`, gebruikt alleen `BUNNY_SITE_STORAGE_PASSWORD` en draait de site-guard vóór de upload (zoals `deployWorkflow.test.ts`) | `apps/site/src/deploySiteWorkflow.test.ts` |
| T13 | Sitemap: de pagina's in §2, de `input` van `vite.config.ts` en de links in `delen/kop.html` komen overeen | `apps/site/src/pages.test.ts` |
| T14 | De plugin voor de delen: vervangt `kop` en `voet`, zet `aria-current="page"` op de juiste link, en gooit bij een onbekende plaatshouder | `apps/site/src/delen.test.ts` |

### 12.2 Browser (Playwright, Chrome van de runner, tegen `vite preview` met de headers uit `hosting/site-security-headers.json`)

| # | Test |
|---|---|
| E1 | Elke pagina laadt met status 200, zonder `console`-fouten en zonder `securitypolicyviolation` |
| E2 | Elke pagina doet alleen verzoeken naar de eigen origin (`page.on('request')`) |
| E3 | axe-core (`@axe-core/playwright`, regels `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`) zonder fouten, in licht en donker thema |
| E4 | `lang="nl-BE"`, de eerste Tab focust de sprongkoppeling, Enter zet de focus op `main`; precies één `h1`, geen sprong in kopniveaus |
| E5 | Op 360 px en 320 px breed: `scrollWidth <= clientWidth` op elke pagina |
| E6 | Na `document.cookie`, `localStorage.length`, `indexedDB.databases()` en `navigator.serviceWorker.getRegistrations()` (in de testcontext) is er niets |
| E7 | De lettertypes komen van de eigen origin (`document.fonts` geladen, geen fallback) |
| E8 | **Lokaal, `PLAYWRIGHT_WEBKIT=1`:** E1, E4 en E5 in WebKit. Resultaat in de PR |
| E9 | **Manueel:** 200% tekstgrootte in Safari en Chrome (alleen tekst vergroten), Safari op iPhone; screenshots of notitie in de PR zonder persoonsgegevens |

### 12.3 Na elke deploy (`deploy-site.yml`, job `controle-live`)

| # | Test |
|---|---|
| L1 | De live `index.html` is gelijk aan de build (SHA-256), met wachten tot 10 minuten (cache 5 minuten) |
| L2 | `node scripts/security-headers.mjs --config hosting/site-security-headers.json --streng --controleer "$SITE_URL" --pad <elke pagina uit §2> --pad /assets/<css> --pad /favicon.svg --fout-pad "/binnenzak-controle-bestaat-niet-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.html" --fout-sha256 <SHA-256 van dist/404.html>` : op `/`, `/index.html`, **elke pagina uit de sitemap** (§2, `PAGINAS` in `apps/site/delen.ts`; `deploySiteWorkflow.test.ts` faalt als er een ontbreekt), het CSS-bestand en `/favicon.svg` zijn de verwachte headers gelijk aan het bestand, en er komt geen verboden extra header mee (`Set-Cookie`, `NEL`, `Report-To`, `Reporting-Endpoints`, `Link`, `Refresh`, `Speculation-Rules`, `Access-Control-Allow-*`, `Content-Security-Policy-Report-Only`, `Clear-Site-Data`, en een `Alt-Svc` die een andere host noemt; `h3=":443"` op dezelfde host mag). Op een **echt 404-antwoord** (`--fout-pad`, elke run een ander niet-bestaand pad, zodat een gecachet 404 niets verbergt) moet de status 404 zijn, geldt dezelfde denylist, en moet de body byte voor byte gelijk zijn aan `dist/404.html` uit de build (SHA-256, zoals L1). Waarom de hash: zonder die vergelijking is "het foutpad toont onze statische 404.html" een aanname, en een foutpagina van Bunny die iets van een ander domein laadt, bleef groen. De verwachte headers (ook de CSP) worden op het foutpad nog **niet** geëist, omdat niet geweten is of Bunny de Edge Rules op een 404 toepast (§11). Zolang dat onbekend is, maakt de hash de controle sluitend: onze 404.html laadt alleen de eigen CSS en favicon, heeft geen script en is vóór de upload door de site-guard gecontroleerd. Zodra vaststaat dat de Edge Rules daar gelden, komt `--fout-headers` bij L2 (bunny.md §10.5). De melding noemt alleen pad en headernaam, nooit de body of een headerwaarde |
| L3 | Playwright (Chrome van de runner) opent elke pagina op `$SITE_URL` en faalt bij één verzoek naar een andere host dan die van `$SITE_URL`, bij een CSP-fout in de console, en als de browser na het laden een cookie heeft (alleen het aantal wordt gemeld). Het opent ook een willekeurig niet-bestaand pad (de foutpagina zoals Bunny ze toont) met dezelfde eisen, zonder status 200 te eisen. De negatieve test in `apps/site/e2e/site.spec.ts` bewijst dat dezelfde bewaking (`e2e/vreemd.ts`) een verzoek naar een andere host op een 404-pagina ziet |
| L4 | Zodra `SITE_URL` = `https://binnenzak.be`: `https://www.binnenzak.be/privacy.html` geeft **301** met `Location: https://binnenzak.be/privacy.html`, en `http://binnenzak.be/` stuurt door naar `https://` |

**Afwijking van het acceptatiecriterium "exact overeenkomen" (#110), ter aanvaarding door de PO.** L2 controleert niet dat de live headers letterlijk exact het headersbestand zijn, maar: (1) elke header uit het bestand is live aanwezig met dezelfde waarde, en (2) geen enkele header uit de denylist hierboven komt mee, op elke pagina en op een echt 404-antwoord (waar bovendien de body gelijk moet zijn aan `dist/404.html`). Andere headers die Bunny zelf altijd stuurt (`Server`, `CDN-Cache`, `CDN-PullZone`, `Date`, `ETag`, `Last-Modified`, `Content-Type`, …) zijn toegestaan. Waarom: een letterlijke allowlist zou bij elke kleine wijziging aan de kant van Bunny de deploy rood maken, zonder dat er iets lekt. Restrisico: een nieuwe, nog onbekende header die verkeer buiten `binnenzak.be` veroorzaakt, staat niet op de denylist; vul de lijst in `scripts/security-headers.mjs` (`VERBODEN_LIVE`) aan zodra zo'n header bekend wordt.

## 13. Acceptatie van deze spec

- [ ] Een privacy-reviewer heeft de spec goedgekeurd (vermeld in de PR).
- [ ] De PO beslist §6.4 (mailprovider in het register) vóór de livegang.

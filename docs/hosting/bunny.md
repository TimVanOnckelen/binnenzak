# Hosting op Bunny.net

> De app draait op **Bunny.net** (BunnyWay d.o.o., Slovenië): opslag in een Storage Zone, levering via een Pull Zone (CDN) met alleen servers in de EU/EER. Keuze en toets: [B-23](../specs/beslissingen.md), [ADR-0010](../adr/0010-europese-leveranciers.md), [leveranciersregister](../specs/leveranciers.md). Uitvoering: [#2](https://github.com/TimVanOnckelen/binnenzak/issues/2).
>
> De publieke website `binnenzak.be` heeft een eigen Storage Zone en Pull Zone: zie [§10](#10-publieke-website-binnenzakbe-110) ([#110](https://github.com/TimVanOnckelen/binnenzak/issues/110), ADR-0014).
>
> Legende: ✅ aangetoond · ⏳ te verifiëren · ❌ niet voldaan

Dit document is de handleiding voor wie de Pull Zone instelt of nakijkt. De **headers** staan als data in [`hosting/security-headers.json`](../../hosting/security-headers.json): dat bestand is de enige bron. De Edge Rules hieronder zijn er een letterlijke kopie van. `apps/gezinsplan/src/securityHeaders.test.ts` faalt zodra dit document afwijkt van de JSON, en na elke deploy vergelijkt de job `controle-live` de live headers met de JSON.

**Tweede laag:** de build zet dezelfde CSP ook als `<meta http-equiv="Content-Security-Policy">` in `index.html`, meteen na `<meta charset>` (`cspMeta` in `scripts/vite-csp-meta.mjs`, gebruikt door elke app). Ontbreekt of verschilt een Edge Rule, dan blijven `connect-src`, `script-src`, `style-src`, `object-src`, `base-uri` en de rest toch gelden. Alleen `frame-ancestors` werkt niet in een meta-tag; daarvoor blijven de header en `X-Frame-Options` (Edge Rules 1 en 4) nodig. CI en de deploy controleren de meta-tag vóór de upload (`npm run headers:build`), en Playwright test dat een fetch zonder CSP-header nog altijd geblokkeerd wordt.

## 0. Voorwaarden vóór de livegang

Een upload naar de Storage Zone staat meteen publiek op `https://binnenzak.b-cdn.net`, ook zonder CNAME. Daarom zijn er twee poorten.

**Poort 1: vóór de eerste upload.** De deploy uploadt niets zolang de repo-variabele `BUNNY_LIVEGANG_KLAAR` niet exact `ja` is (`deploy.yml`, job `build-and-deploy`; `src/deployWorkflow.test.ts` bewaakt dat). Een merge op `main` geeft dan alleen een waarschuwing in de job `poort-livegang`. Zet de variabele pas als **alles** hieronder afgevinkt is, met datum en initialen in de PR of het issue:

- [ ] Environment `production` bestaat, is beperkt tot de branch `main` en bevat het secret `BUNNY_STORAGE_PASSWORD` als environment-secret (§4).
- [ ] Edge Rules 1 tot en met 7 aangemaakt (§2), met de actie *Set Response Header*, en de cachetijd van de Pull Zone op 5 minuten (§2, Cache).
- [ ] Routingfilter alleen EU/EER, met screenshot (§3).
- [ ] Logging **uit** (niet *geanonimiseerd*) en permanente logopslag uit, met screenshot (§3, §6).
- [ ] Daarna: repo-variabele `BUNNY_LIVEGANG_KLAAR` = `ja` (§4), en *Run workflow* op `main`.

**Poort 2: vóór de CNAME van `app.binnenzak.be` naar Bunny.**

- [ ] Na de eerste upload is `npm run headers:controleer -- https://binnenzak.b-cdn.net --pad /vite.svg` groen.
- [ ] Na de CNAME en SSL: zet de repo-variabele `APP_URL` op `https://app.binnenzak.be`. Tot dan controleert de job `controle-live` het Bunny-domein `https://binnenzak.b-cdn.net`.

**Vóór de eerste deploy met `/signaleringsplan/` ([#179](https://github.com/TimVanOnckelen/binnenzak/issues/179)).** De deploy uploadt heel `dist/`, dus Signaleringsplan gaat online bij de eerste run op `main` na de merge van #179, ook als poort 1 al open staat. Waarom een aparte controle: er komt een tweede app met eigen inhoud bij op dezelfde Pull Zone, en de stand van de logging en de Edge Rules kan sinds de vorige controle veranderd zijn. Daarom, met datum, initialen en screenshot **in de PR van #179**:

- [ ] *Pull Zone → Logging*: logging nog altijd **uit** (niet *geanonimiseerd*) en permanente logopslag uit (§3, §6). Staat ze aan: eerst `BUNNY_LIVEGANG_KLAAR` op `nee`, dan pas mergen.
- [ ] *Pull Zone → Edge Rules*: regels 1 tot en met 7 hebben nog de trigger `*`, en geen enkele regel sluit `/signaleringsplan/` uit of herschrijft een pad naar een `index.html` (§2).
- [ ] Geen nieuw domein in `hosting/security-headers.json` en geen nieuwe leverancier: de app staat op dezelfde Storage Zone en Pull Zone (ADR-0010, B-23).

Wordt de logging ooit weer aangezet zonder nieuwe beslissing (§6), of verandert de routingfilter, zet `BUNNY_LIVEGANG_KLAAR` dan meteen terug op `nee`. Dat stopt nieuwe uploads; wat al online staat, blijft staan tot de instelling hersteld is.

### Voorwaarden om #2 af te sluiten

- [ ] Alles uit §0, plus de rest van de controlelijst in §3 (CNAME, scores van de scanners).
- [ ] Vercel volledig uitgefaseerd volgens §8, uiterlijk op **2026-12-31**.

**Geen voorwaarde voor #2** (besluit PO, 2026-12-14): het schriftelijke antwoord van Bunny op Q-03 vraag 4 (operationele logs, bewaartermijn, locatie). De app levert alleen code, en met de logging uit en een routingfilter op de EU blijft het risico klein. Het antwoord is wel een voorwaarde voor de DPIA ([#32](https://github.com/TimVanOnckelen/binnenzak/issues/32)) en voor de licentie-API. De ⏳ in §6 blijven daarom staan tot het antwoord er is.

## 1. Opzet

| Onderdeel | Instelling | Stand |
|---|---|---|
| Storage Zone | `binnenzak`, hoofdregio Falkenstein (DE), **geen** replicatieregio's buiten de EU | ✅ ingesteld door de PO (2026-12-14) |
| Upload-host | `storage.bunnycdn.com` (hoort bij Falkenstein) | ✅ |
| Pull Zone | `binnenzak.b-cdn.net`, origin = Storage Zone `binnenzak` | ✅ ingesteld door de PO (2026-12-14) |
| Routingfilter | Alleen EU/EER (zie §3) | ⏳ screenshot **vóór** de livegang (§0) |
| Logging | **Uit**, definitief (besluit PO, 2026-12-14; zie §6). Nu staat ze op *geanonimiseerd* (2026-12-14): eerst omzetten | ⏳ PO zet ze uit, screenshot **vóór** de eerste upload (§0, poort 1). Tot dan uploadt de deploy niets. |
| Domein | `app.binnenzak.be` → CNAME bij Vimexx naar `binnenzak.b-cdn.net` | ⏳ menselijke stap |
| Certificaat | Gratis certificaat (Let's Encrypt) via Bunny voor `app.binnenzak.be`, **Force SSL** aan | ⏳ menselijke stap |

Geen Bunny DNS: de DNS blijft bij Vimexx (register).

### Paden in de Storage Zone

Eén Storage Zone en één Pull Zone voor alle apps op `app.binnenzak.be` (shell.md §1.1). Elke app is een vaste map met een eigen `index.html`, zonder routes in de client:

| Pad | Inhoud | Bron in de build | Sinds |
|---|---|---|---|
| `/`, `/index.html`, `/assets/…`, `/vite.svg` | Gezinsplan (tot de verhuizing naar `/gezinsplan/` in [#108](https://github.com/TimVanOnckelen/binnenzak/issues/108); daarna de launcher) | `dist/` | #2 |
| `/signaleringsplan/`, `/signaleringsplan/index.html`, `/signaleringsplan/assets/…`, `/signaleringsplan/favicon.svg` | Signaleringsplan | `dist/signaleringsplan/` | #179 |

Een nieuw pad vraagt geen nieuwe Edge Rule (de trigger `*` dekt het, §2), wel een regel in deze tabel, in §5 en in §6, en een uitbreiding van `controle-live`.

## 2. Edge Rules (manueel aan te maken in de Pull Zone)

De headers worden niet via de API gezet: dat vraagt een account-API-sleutel, en die mag niet in CI (register, "Toegang vanuit CI"). Maak de regels daarom manueel aan in *Pull Zone `binnenzak` → Edge Rules → Add Edge Rule*. Kopieer elke waarde **letterlijk** uit de codeblokken (geen regeleinden, geen extra spaties).

Laat *Trigger matching type* op **Match Any** staan, behalve waar anders vermeld.

> ⚠️ **Kies als actie *Set Response Header*, niet *Add Request Header*.** De interface toont *Origin → Add Request Header* bovenaan. Die voegt de header toe aan het verzoek naar de Storage Zone, niet aan het antwoord voor de bezoeker. Dan ontbreken alle headers live (zo gebeurd op 2026-12-14). Je mag de 7 headers als 7 acties in één regel zetten.

### Security-headers (gelden voor elk antwoord)

Trigger voor regels 1 tot en met 7: **Request URL** met patroon `*`. Die trigger dekt ook `/signaleringsplan/` (#179): er komt geen aparte regel per app, zodat een nieuw pad nooit zonder headers live kan staan. Maak **geen** regel die een onbekend pad naar een `index.html` herschrijft en stel geen eigen foutpagina in die naar een app wijst: de apps hebben geen SPA-fallback, een onbekend pad zoals `/signaleringsplan/bestaat-niet` moet een 404 geven (B-50, shell.md §1.1). `controle-live` controleert dat (§5).

1. **CSP**. Actie *Set Response Header*, naam `Content-Security-Policy`, waarde:
   ```
   default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src https://api.binnenzak.be https://graph.microsoft.com https://login.microsoftonline.com https://www.googleapis.com https://oauth2.googleapis.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'none'
   ```
2. **HSTS**. Actie *Set Response Header*, naam `Strict-Transport-Security`, waarde:
   ```
   max-age=31536000
   ```
3. Actie *Set Response Header*, naam `X-Content-Type-Options`, waarde:
   ```
   nosniff
   ```
4. Actie *Set Response Header*, naam `X-Frame-Options`, waarde:
   ```
   DENY
   ```
5. Actie *Set Response Header*, naam `Referrer-Policy`, waarde:
   ```
   no-referrer
   ```
6. Actie *Set Response Header*, naam `Permissions-Policy`, waarde:
   ```
   camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
   ```
7. Actie *Set Response Header*, naam `Cross-Origin-Opener-Policy`, waarde:
   ```
   same-origin
   ```

### Cache (instelling van de Pull Zone, geen Edge Rules)

Besluit PO (2026-12-14): geen Edge Rules voor `Cache-Control`. In *Pull Zone → Caching*:

| Instelling | Waarde |
|---|---|
| Cache Expiration Time | **5 minuten** |
| Browser Cache Expiration | **5 minuten**, of *Match server cache expiration* |

Zo is een nieuwe deploy na hoogstens ±5 minuten overal zichtbaar, zonder purge en dus zonder account-API-sleutel in CI. Oude asset-bestanden blijven staan (§5), zodat een index uit de cache nooit naar een ontbrekend bestand verwijst. De live-controle na de deploy wacht tot 10 minuten op de nieuwe `index.html` en controleert `Cache-Control` niet.

### Instellingen van de Pull Zone die de headers of de bestanden raken

| Instelling | Waarde | Waarom |
|---|---|---|
| Force SSL | **aan** | Geen enkele pagina over http. |
| HSTS-optie van Bunny (als die er is) | **uit** | HSTS komt uit regel 2. Twee bronnen geven een dubbele header, en `controle-live` faalt dan. |
| Bunny Optimizer (minify, afbeeldingen) | **uit** | Mag de uitgeleverde bestanden niet wijzigen: anders klopt de vergelijking met de release-checksums niet meer, en een proxy die code aanpast, is net wat ADR-0001 uitsluit. |
| CORS-headers toevoegen | **uit** | De app heeft geen CORS nodig. |
| Perma-Cache, Origin Shield buiten de EU | **uit** | Verwerking enkel in de EU (E3). |
| Browser cache expiration | 5 minuten, of *Match server cache expiration* | Zie §2, Cache. |

⏳ Niet geweten: hoeveel Edge Rules het plan van Bunny toelaat, en of Edge Rules ook gelden voor de foutpagina (404). Kijk dat na bij het aanmaken. `controle-live` (L2) eist de verwachte headers alleen op antwoorden met status 200; op een echt 404-antwoord controleert het enkel dat er geen verboden header (cookie, rapportage-eindpunt, …) meekomt.

## 3. Controlelijst EU/EER (E3)

Na het instellen en na elke wijziging van de Pull Zone, met een screenshot hieronder:

- [ ] *Pull Zone → Routing → Routing Filters*: alleen **Europe** (EU/EER), geen andere regio's. ⏳ screenshot
- [ ] *Pull Zone → Logging*: logging **uit** (niet alleen geanonimiseerd, zie §6). Permanente logopslag uit. ⏳ screenshot
- [ ] *Storage Zone → Replication*: geen regio's buiten de EU. ⏳ screenshot
- [ ] `dig +short CNAME app.binnenzak.be` geeft `binnenzak.b-cdn.net.` ⏳
- [ ] Mozilla Observatory en securityheaders.com op `https://app.binnenzak.be` geven minstens **A**. ⏳ link of screenshot in de PR

## 4. GitHub

| Soort | Naam | Waarde |
|---|---|---|
| Variabele | `BUNNY_STORAGE_ZONE` | `binnenzak` |
| Variabele | `BUNNY_STORAGE_HOST` | `storage.bunnycdn.com` |
| Variabele | `BUNNY_LIVEGANG_KLAAR` | `ja`, **pas** als poort 1 van §0 volledig afgevinkt is. Zolang ze ontbreekt of iets anders is, uploadt de deploy niets. Een repo-variabele, geen environment-variabele: GitHub leest de `if` van de job voordat de environment geladen is. |
| Secret | `BUNNY_STORAGE_PASSWORD` | Het wachtwoord van de Storage Zone (*Storage Zone → FTP & API Access → Password*). **Nooit** de API-sleutel van het account. |

**Verplicht vóór de eerste deploy:** maak de environment `production` aan (*Settings → Environments → New environment*), zet bij *Deployment branches and tags* **Selected branches** met alleen `main`, en zet het secret daar als **environment-secret**, niet als repository-secret. Waarom: de workflow slaat andere branches over (`if: github.ref == 'refs/heads/main'`), maar bij *Run workflow* leest GitHub de workflow van de gekozen branch, en die branch kan de controle weghalen. Alleen de beperking van de environment houdt dan het wachtwoord, en dus de upload, bij `main`. Bestaat de environment niet, dan maakt GitHub ze bij de eerste run aan **zonder** beperking.

De workflow controleert dat `BUNNY_STORAGE_HOST` een storage-host van Bunny is en `BUNNY_STORAGE_ZONE` een geldige naam, voordat het wachtwoord vertrekt.

De secrets `VERCEL_*` verdwijnen met de uitfasering van Vercel (§8).

## 5. Deploy

[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml), bij elke push op `main` en manueel (*workflow_dispatch*, alleen op `main`; een andere branch of tag wordt overgeslagen), en alleen als `BUNNY_LIVEGANG_KLAAR` = `ja` (§0, poort 1). Anders draait alleen de job `poort-livegang`, die een waarschuwing geeft en niets uploadt:

1. Dezelfde controles als CI: audit, lint, tests, privacy-guard op de bron, de CSP-test in Chrome (Playwright), build, privacy-guard op de build, en de meta-CSP in de build van elke app (`npm run headers:build` voor `dist/index.html`, `npm run headers:build:signaleringsplan` voor `dist/signaleringsplan/index.html`). Ontbreekt `dist/signaleringsplan/` (bv. na een aparte build van Gezinsplan, die tot #108 heel `dist/` leegmaakt), dan faalt de deploy vóór de upload.
2. Upload met `curl` naar de Storage API (`PUT https://storage.bunnycdn.com/binnenzak/<pad>`), met de SHA-256 in de header `Checksum`. Eerst alle bestanden die geen `index.html` zijn, dan de `index.html` van de apps in submappen (`signaleringsplan/index.html`), en die van de root als allerlaatste. Zo verwijst een live index nooit naar assets die er nog niet staan.
3. Oude gehashte bestanden in `/assets/` en `/signaleringsplan/assets/` blijven staan, voor wie nog een oudere `index.html` in de cache heeft. De Storage Zone groeit dus langzaam; opruimen kan manueel.
4. Geen purge van de CDN-cache: daarvoor is een account-API-sleutel nodig. De cachetijd van de Pull Zone is 5 minuten (§2, Cache), dus een nieuwe `index.html` is na hoogstens ±5 minuten live. De stap *De live index.html is de nieuwe* in `controle-live` wacht tot 10 minuten.
5. Job `controle-live`: wacht tot `https://app.binnenzak.be/index.html` en `https://app.binnenzak.be/signaleringsplan/index.html` gelijk zijn aan de build, en vergelijkt dan de headers van `/`, `/index.html`, een bestand in `/assets/`, `/vite.svg`, `/signaleringsplan/`, `/signaleringsplan/index.html`, een bestand in `/signaleringsplan/assets/` en `/signaleringsplan/favicon.svg` met `hosting/security-headers.json`. Daarnaast vraagt ze `/signaleringsplan/bestaat-niet` op met `--niet-gevonden`: dat moet een **404** geven (geen fallback naar `index.html`, B-50) zonder verboden header zoals `Set-Cookie`, `NEL` of `Report-To` (ADR-0001). Op dat 404-antwoord eist ze de security-headers niet, want of de Edge Rules op een foutpagina gelden, is nog niet geweten (§2), en ze leest de body niet. Een verschil maakt de job rood. Manueel:
   ```
   npm run headers:controleer -- https://app.binnenzak.be --pad /signaleringsplan/ --pad /signaleringsplan/index.html --niet-gevonden /signaleringsplan/bestaat-niet
   ```
   Zolang het domein nog niet naar Bunny wijst, is deze job rood; de upload zelf is dan wel gelukt.

## 6. Webserverlogs (DPIA)

De app zelf logt niets naar een server en stuurt geen inhoud naar Bunny (ADR-0001). Bunny ziet alleen wat elke webserver ziet bij het leveren van de bestanden.

**Beslissing voor #2: de logging van de Pull Zone staat uit** tot Bunny vraag 4 van Q-03 schriftelijk beantwoordt. Waarom: zolang we niet weten welk deel van het IP-adres de anonimisering weghaalt, hoe lang de logs bewaard worden en waar, kunnen we E3 (verwerking enkel in de EU, ook logs) niet aantonen en niets zinnigs in de DPIA zetten. In een kleine voorziening kan een gedeeltelijk IP-adres samen met user-agent en tijdstip een begeleider herkenbaar maken. Logging opnieuw aanzetten (bv. met het IP-adres op *Drop*) vraagt een nieuwe beslissing, met de antwoorden van Bunny in deze tabel.

| Vraag | Antwoord | Stand |
|---|---|---|
| Worden er CDN-logs bijgehouden? | **Nee**: logging van de Pull Zone uit (zie hierboven). De deploy uploadt pas als dat met een screenshot aangetoond is (§0, poort 1), zodat er geen bezoekers zijn zolang ze nog aan staat. Voor `/signaleringsplan/` opnieuw nagekeken vóór de merge van #179 (§0), met screenshot in die PR. | ⏳ screenshot (§3), vóór de eerste upload |
| Wat zou er in een CDN-log staan als ze aan stond? | Per request: tijdstip, URL-pad, status, bytes, cache-status, edge-locatie, user-agent, referer, landcode en het IP-adres van de bezoeker. | ⏳ exacte velden bevestigen (Q-03 vraag 4) |
| Staat er inhoud van plannen in? | **Nee.** Geen enkele app heeft routes, querystrings of hash-routes met inhoud: elke URL is een vast bestand. Gezinsplan: `/`, `/index.html`, `/assets/…`. Signaleringsplan (#179): `/signaleringsplan/`, `/signaleringsplan/index.html`, `/signaleringsplan/assets/…`, `/signaleringsplan/favicon.svg`. Welk document Gezinsplan opent, gaat via `sessionStorage` en nooit via de URL (`packages/core/src/handoff.ts`); de enige querystring is een vaste markering voor het einde van een gedeelde sessie, zonder inhoud (`packages/core/src/deviceSession.ts`). Signaleringsplan leest geen querystring, hash of pad. Het plan blijft in de browser. **Herbeoordelen** (deze rij, de DPIA en §0) zodra een app een querystring, een pad of een hash-route met inhoud of een document-ID krijgt, of er een nieuw pad bijkomt. | ✅ volgt uit de code |
| Staan er namen of e-mailadressen in? | Nee: de app heeft geen account en stuurt geen formulieren (`form-action 'none'`). | ✅ volgt uit de code |
| Anonimisering van het IP-adres | N.v.t. zolang de logging uit staat. Welk deel van het IP-adres de standaardanonimisering weghaalt, is niet bevestigd; daarom staat ze niet aan. | ⏳ Q-03 vraag 4 |
| Bewaartermijn | Geen CDN-logs van bezoekers, dus geen bewaartermijn. Niet bekend: of Bunny los daarvan operationele logs (misbruik, facturatie) bijhoudt, en hoe lang. | ⏳ Q-03 vraag 4 |
| Locatie van de logs | Geen CDN-logs. Voor eventuele operationele logs: niet bekend (verwacht: EU). | ⏳ Q-03 vraag 4 |
| Permanente logopslag (export naar een Storage Zone) | **Uit.** | ⏳ screenshot (§3) |
| Logs van de Storage Zone | De uploads komen van GitHub-runners (CI), niet van eindgebruikers. Of Bunny die apart logt, is niet bekend. | ⏳ Q-03 vraag 4 |
| Wie heeft toegang? | Het Bunny-account van de PO. Bunny zelf: zie E2 in het register. | ⏳ Q-03 vraag 1 |

Werk deze tabel bij zodra Bunny vraag 4 beantwoordt, en neem ze over in de DPIA ([#32](https://github.com/TimVanOnckelen/binnenzak/issues/32)).

## 7. Rollback

- **Gewone weg:** `git revert` van de foute commit op `main` (via een PR). De deploy uploadt dan de vorige versie. Oude assets staan er nog, dus de rollback is meteen compleet zodra `index.html` vervangen is.
- **Geen deploy van een oudere tag of branch:** *Run workflow* deployt alleen `main` (§4, §5). Een oudere versie gaat online via een revert op `main`, zodat ook een rollback gereviewd is.
- **Bunny onbereikbaar of fout ingesteld:** **niet** terug naar Vercel: Vercel faalt op E1 en E2 en wordt uitgefaseerd (§8). De terugval is Scaleway (register), met dezelfde headers uit `hosting/security-headers.json` en de meta-CSP uit de build. Tot die er staat, is de app onbereikbaar; de gebruikersgegevens staan in de browser en gaan daardoor niet verloren.

## 8. Vercel uitfaseren

Het issue vraagt om Vercel te verlaten, en het register zet Vercel bij de afgewezen leveranciers (faalt op E1 en E2, ADR-0010). Een oude deploy die online blijft, verwerkt IP-adressen en requests in de VS, heeft de nieuwe CSP niet (die zit alleen in de Edge Rules en de nieuwe build) en bevat een verouderde privacytekst. Dit is daarom een **voorwaarde om #2 af te sluiten**, met als einddatum **2026-12-31**.

Menselijke stappen, in deze volgorde, met datum en initialen in de PR of het issue:

- [ ] De livegang op Bunny is gebeurd (§0) en `controle-live` is groen.
- [ ] In het Vercel-dashboard: **alle deployments** verwijderd, ook de preview-deploys van PR's (`*.vercel.app`).
- [ ] Het Vercel-project verwijderd (*Settings → Advanced → Delete Project*), en eventuele eigen domeinen losgekoppeld.
- [ ] Controle: de vroegere productie-URL en minstens één vroegere preview-URL op `*.vercel.app` geven geen app meer (404 of `DEPLOYMENT_NOT_FOUND`).
- [ ] De GitHub-integratie van Vercel uit de repo verwijderd (*Settings → GitHub Apps*), zodat er geen nieuwe preview-deploys meer komen.
- [ ] De secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` en `VERCEL_PROJECT_ID` verwijderd (*Settings → Secrets and variables → Actions*).
- [ ] Het Vercel-account opgezegd, of als het nog voor iets anders dient: genoteerd in het register.
- [ ] De status in het [leveranciersregister](../specs/leveranciers.md) bijgewerkt naar "verwijderd" met de datum.

Is 2026-12-31 niet haalbaar, dan beslist de PO over een nieuwe datum, en blijft #2 tot dan open.

## 9. Bewust niet (nog) ingesteld

- ❌ **Open acceptatiecriterium van #179, niet gebouwd:** een `.binnenzak`-bestand opent via de launcher in de app uit het veld `app` (B-20), met PWA-`file_handlers` in het manifest van de suite. Dit is **geen afgewerkt onderdeel van #179** en ook geen beslissing om het te laten vallen: het wacht op een beslissing van de PO (criterium uit #179 halen en naar een vervolgissue verplaatsen, of #179 open laten). Waarom niet in deze wijziging gebouwd: er is nog geen manifest (dat komt met #108, shell.md §1.4), `file_handlers` valt uitdrukkelijk buiten shell.md (§1.4, §12), en er is geen spec voor hoe de launcher een bestand (of een `FileSystemFileHandle` uit `launchQueue`) aan een app overdraagt. De overdracht via `sessionStorage` (shell.md §2.3) draagt alleen een UUID, geen bestand. Die keuze raakt de opslag van handles (ADR-0015) en de gedeelde modus (ADR-0007), en vraagt dus eerst een spec van de architect (`tier:kritiek`). Voor de hosting verandert er niets: het manifest wordt een vast bestand `/manifest.webmanifest` onder dezelfde Edge Rules, zonder nieuw domein. Wordt het gebouwd, dan komt het pad in de tabel van §1 en in `controle-live`.
- `script-src` en `frame-src` voor Google en Microsoft (architectuur §8.1): komen samen met de connectors en SSO.
- `includeSubDomains` en `preload` in HSTS: niet omkeerbaar op korte termijn en raken andere subdomeinen.
- Een CSP-rapportage-endpoint (`report-to`): zou een extra dienst of extra verkeer betekenen.
- Preview-deploys per PR.
- Edge Rules automatisch aanmaken via de API: vraagt een account-API-sleutel in CI.

## 10. Publieke website binnenzak.be (#110)

> De publieke website (`apps/site/`) staat in een **aparte Storage Zone en Pull Zone**, los van de app ([ADR-0014](../adr/0014-publieke-website-aparte-statische-origin.md) punt 1 en 4, [spec website](../specs/website.md) §4.6). Enige bron voor de headers: [`hosting/site-security-headers.json`](../../hosting/site-security-headers.json). De Edge Rules hieronder zijn er een letterlijke kopie van; `apps/site/src/siteHeaders.test.ts` (T11) faalt zodra deze paragraaf afwijkt, en de site-guard (H1 tot H5) faalt als het bestand ruimer is dan ADR-0014.
>
> **Geen tweede laag:** anders dan de app heeft de site geen meta-CSP (spec §4.3). De site laadt geen script en maakt geen verbinding, en de site-guard controleert de build vóór de upload. Een ontbrekende Edge Rule ziet `controle-live` na de upload.

### 10.0 Poort vóór de livegang

Een upload staat meteen publiek op `https://binnenzak-site.b-cdn.net`, ook zonder DNS. De deployjob van de site uploadt niets zolang de repo-variabele `BUNNY_SITE_LIVEGANG_KLAAR` niet exact `ja` is (`deploy-site.yml`, job `build-en-upload`; `apps/site/src/deploySiteWorkflow.test.ts` bewaakt dat). Een merge op `main` geeft dan alleen een waarschuwing in de job `poort-livegang`.

**Poort 1: vóór de eerste upload.** Zet de variabele pas als **alles** hieronder afgevinkt is, met datum en initialen in de PR of het issue:

- [ ] Environment `site-production` bestaat, is beperkt tot de branch `main` en bevat het secret `BUNNY_SITE_STORAGE_PASSWORD` als environment-secret (§10.7).
- [ ] Storage Zone `binnenzak-site`: hoofdregio in de EU (Falkenstein, DE), **geen** replicatieregio's buiten de EU, met screenshot.
- [ ] Pull Zone `binnenzak-site`: routingfilter alleen **EU/EER**, met screenshot.
- [ ] Pull Zone `binnenzak-site`: **Logging uit** (niet *geanonimiseerd*) en **permanente logopslag uit**, met screenshot (zoals §6).
- [ ] Logging van de Pull Zone van de site staat uit (bewijs: screenshot of API-resultaat). De tekst op `/privacy.html` zegt dat de site pas online gaat als dat zo is.
- [ ] Bunny Optimizer **uit**, Force SSL **aan**, cachetijd 5 minuten (§10.5).
- [ ] Edge Rules 1 tot en met 7 aangemaakt (§10.2), met de actie *Set Response Header*.
- [ ] **Mailbox van het contactadres** (`hallo@binnenzak.be`, spec §6.4): de mailprovider en de MX-records staan in het [leveranciersregister](../specs/leveranciers.md) en voldoen aan ADR-0010 regel 1. Die mailbox ontvangt persoonsgegevens van bezoekers (naam, e-mailadres, wat ze schrijven). Zolang dit niet beslist is, blijft de poort dicht.
- [ ] De pagina's hebben hun echte teksten ([#111](https://github.com/TimVanOnckelen/binnenzak/issues/111)). De skeletten uit #110 zijn niet bedoeld om publiek te staan.
- [ ] Daarna: repo-variabele `BUNNY_SITE_LIVEGANG_KLAAR` = `ja`, en *Run workflow* van *Website binnenzak.be naar Bunny* op `main`.

**Poort 2: vóór de DNS van `binnenzak.be` naar Bunny** ([#102](https://github.com/TimVanOnckelen/binnenzak/issues/102)).

- [ ] Na de eerste upload is `controle-live` groen op `https://binnenzak-site.b-cdn.net` (L1 tot L3).
- [ ] De PO heeft de DNS van de apex beslist (ALIAS/flattening bij Vimexx, of een andere EU-oplossing uit het register) en de uitzondering voor Let's Encrypt in het register uitgebreid naar `binnenzak.be` en `www.binnenzak.be`. **Geen livegang op `binnenzak.be` zonder die beslissing.**
- [ ] Hostnamen en certificaten (§10.4) en de redirect van `www` (§10.3) ingesteld.
- [ ] Repo-variabele `SITE_URL` = `https://binnenzak.be`. Vanaf dan controleert `controle-live` ook de 301 van `www` en de omleiding van `http` naar `https` (L4).

Wordt de logging ooit weer aangezet zonder nieuwe beslissing, verandert de routingfilter, of toont `controle-live` een verzoek buiten de eigen host: zet `BUNNY_SITE_LIVEGANG_KLAAR` meteen terug op `nee` en zoek de oorzaak (spec §9). Wat al online staat, blijft staan tot de instelling hersteld is.

### 10.1 Opzet

| Onderdeel | Instelling | Stand |
|---|---|---|
| Storage Zone | `binnenzak-site`, hoofdregio Falkenstein (DE), **geen** replicatieregio's buiten de EU. Apart van `binnenzak` (de app): het wachtwoord van de ene kan de andere niet schrijven | ⏳ PO maakt ze aan |
| Upload-host | `storage.bunnycdn.com` (hoort bij Falkenstein) | ⏳ |
| Pull Zone | `binnenzak-site` → `binnenzak-site.b-cdn.net`, origin = Storage Zone `binnenzak-site` | ⏳ PO maakt ze aan |
| Routingfilter | Alleen EU/EER (zoals §3) | ⏳ screenshot vóór de eerste upload |
| Logging | **Uit**, en permanente logopslag uit (zoals §6, B-23) | ⏳ screenshot vóór de eerste upload |
| Hostnamen | `binnenzak.be` en `www.binnenzak.be` (§10.4) | ⏳ na #102 |
| Certificaat | Let's Encrypt via Bunny, per hostnaam, **Force SSL** aan | ⏳ na #102 (uitzondering in het register uit te breiden) |

### 10.2 Edge Rules (manueel aan te maken in de Pull Zone van de site)

Maak de regels aan in *Pull Zone `binnenzak-site` → Edge Rules → Add Edge Rule*, zoals in §2: actie ***Set Response Header*** (niet *Add Request Header*), trigger **Request URL** met patroon `*`, *Match Any*. Kopieer elke waarde **letterlijk** uit de codeblokken. Je mag de 7 headers als 7 acties in één regel zetten.

De CSP verschilt van die van de app (strenger: geen script, geen verbinding); de andere zes zijn gelijk aan §2.

1. **CSP**. Actie *Set Response Header*, naam `Content-Security-Policy`, waarde:
   ```
   default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'
   ```
2. **HSTS**. Actie *Set Response Header*, naam `Strict-Transport-Security`, waarde:
   ```
   max-age=31536000
   ```
3. Actie *Set Response Header*, naam `X-Content-Type-Options`, waarde:
   ```
   nosniff
   ```
4. Actie *Set Response Header*, naam `X-Frame-Options`, waarde:
   ```
   DENY
   ```
5. Actie *Set Response Header*, naam `Referrer-Policy`, waarde:
   ```
   no-referrer
   ```
6. Actie *Set Response Header*, naam `Permissions-Policy`, waarde:
   ```
   camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
   ```
7. Actie *Set Response Header*, naam `Cross-Origin-Opener-Policy`, waarde:
   ```
   same-origin
   ```

Geen andere headers: geen `Set-Cookie`, geen `Access-Control-Allow-*`, geen `Link`, geen rapportage-eindpunt (`report-uri`, `report-to`, `Reporting-Endpoints`, `NEL`). De site-guard faalt als het headersbestand er een bevat (H3, H4).

### 10.3 Redirect van `www` naar de apex (Edge Rule 8)

In dezelfde Pull Zone, geen derde dienst en geen redirect bij de registrar (ADR-0014 punt 5):

- Trigger: **Request URL** met patroon `https://www.binnenzak.be/*` (en `http://www.binnenzak.be/*`), *Match Any*.
- Actie: **Redirect**, status **301**, doel `https://binnenzak.be` + hetzelfde pad (de padvariabele van Bunny, bv. `https://binnenzak.be{{path}}`).
- ⏳ Niet geweten (spec §11): of de actie *Redirect* een echte 301 geeft (en niet alleen 302) en het pad behoudt. Kijk dat na bij het aanmaken. `controle-live` (L4) controleert dat `https://www.binnenzak.be/privacy.html` een **301** geeft met `Location: https://binnenzak.be/privacy.html`. Lukt een 301 met pad niet, dan beslist de PO vóór de livegang; geen workaround met een derde dienst.

### 10.4 Hostnamen en certificaten

- *Pull Zone `binnenzak-site` → Hostnames*: voeg `binnenzak.be` en `www.binnenzak.be` toe, elk met het gratis certificaat (Let's Encrypt) en **Force SSL** aan.
- DNS volgt #102: de apex via ALIAS/flattening bij Vimexx (of een andere EU-oplossing uit het register), `www` als CNAME naar `binnenzak-site.b-cdn.net`.
- Let's Encrypt (ISRG, VS) ziet alleen de domeinnamen. De uitzondering in het register noemt nu alleen `app.binnenzak.be`; de PO breidt ze uit vóór het certificaat aangevraagd wordt.
- HSTS zonder `includeSubDomains` en `preload` (§9). HSTS op de apex geldt alleen voor de apex.

### 10.5 Instellingen van de Pull Zone van de site

| Instelling | Waarde | Waarom |
|---|---|---|
| Force SSL | **aan** | Geen enkele pagina over http. L4 controleert `http://binnenzak.be/` → `https://`. |
| HSTS-optie van Bunny | **uit** | HSTS komt uit Edge Rule 2; twee bronnen geven een dubbele header. |
| Bunny Optimizer (minify, afbeeldingen) | **uit** | Mag HTML en CSS niet herschrijven of iets injecteren. L1 vergelijkt de live `index.html` met de build (SHA-256), L3 faalt bij een verzoek buiten de eigen host. |
| CORS-headers toevoegen | **uit** | De site heeft geen CORS nodig. |
| Perma-Cache, Origin Shield buiten de EU | **uit** | Verwerking enkel in de EU (E3). |
| Cache Expiration Time en Browser Cache Expiration | **5 minuten** | Zoals §2, Cache. Geen purge vanuit CI. |

⏳ Niet geweten (spec §11): hoe Bunny een eigen 404-pagina toont (vermoedelijk een bestand `bunnycdn_errors/404.html` in de Storage Zone) en of de Edge Rules ook op een 404 gelden. De build bevat `404.html`; kijk de rest na bij het instellen.

`controle-live` vraagt bij elke run een ander niet-bestaand pad op en eist:

- **L2:** status 404, geen verboden header (`NEL`, `Report-To`, `Set-Cookie`, `Speculation-Rules`, een `Alt-Svc` naar een andere host, …), en een body die **byte voor byte** gelijk is aan `apps/site/dist/404.html` uit dezelfde build (SHA-256). Toont Bunny zijn eigen foutpagina, dan wordt L2 dus rood, ook als die pagina er onschuldig uitziet. Zorg bij het instellen dat Bunny op een 404 onze `404.html` toont (vermoedelijk door ze ook als `bunnycdn_errors/404.html` in de Storage Zone te zetten; nog na te kijken, en de upload doet dat nu niet). Lukt dat niet zonder workaround, dan beslist de PO vóór de livegang.
- **L3:** Chrome opent dat foutpad en faalt bij elk verzoek naar een andere host, een CSP-fout of een cookie. Status 200 wordt daar niet geëist.

De CSP (en de andere verwachte headers) wordt op het foutpad **nog niet** geëist, omdat niet geweten is of de Edge Rules op een 404 gelden. Zolang dat onbekend is, maakt de hash de controle sluitend: onze 404.html laadt alleen de eigen CSS en favicon en heeft geen script. Blijkt bij het instellen dat de Edge Rules ook op een 404 gelden, voeg dan `--fout-headers` toe aan de L2-regel in `deploy-site.yml`; vanaf dan is ook de CSP op het foutpad een eis.

- [ ] Nagekeken hoe Bunny een 404 van de site toont, en dat het onze `404.html` is (L2 groen op het foutpad).
- [ ] Nagekeken of de Edge Rules op een 404 gelden. Zo ja: `--fout-headers` toegevoegd aan L2.

Zet geen Edge Rule of foutpagina-instelling die verboden headers toevoegt, ook niet alleen voor fouten.

### 10.6 Logs

Zoals §6: de logging van de Pull Zone van de site staat **uit**. De site heeft geen formulieren, geen querystrings en geen cookies; Bunny ziet bij het leveren alleen wat elke webserver ziet (IP-adres, user-agent, pad). De tekst op `/privacy.html` (spec §3.3) zegt dat, en ook dat het antwoord van Bunny op Q-03 vraag 4 (operationele logs) nog openstaat.

### 10.7 GitHub

| Soort | Naam | Waarde |
|---|---|---|
| Variabele | `BUNNY_SITE_STORAGE_ZONE` | `binnenzak-site` |
| Variabele | `BUNNY_SITE_STORAGE_HOST` | `storage.bunnycdn.com` |
| Variabele | `BUNNY_SITE_LIVEGANG_KLAAR` | `ja`, **pas** als poort 1 van §10.0 volledig afgevinkt is. Een repo-variabele, geen environment-variabele (zie §4). |
| Variabele | `SITE_URL` | Leeg tot de livegang op de apex (dan test `controle-live` `https://binnenzak-site.b-cdn.net`); daarna `https://binnenzak.be` (poort 2). |
| Secret | `BUNNY_SITE_STORAGE_PASSWORD` | Het wachtwoord van de Storage Zone `binnenzak-site` (*Storage Zone → FTP & API Access → Password*), als **environment-secret** van `site-production`. **Nooit** de API-sleutel van het account, en niet het wachtwoord van de zone van de app. |

Maak de environment `site-production` aan vóór de eerste run (*Settings → Environments → New environment*), met *Deployment branches and tags* = **Selected branches**, alleen `main`. Waarom: zie §4. `scripts/bunny-upload.sh` controleert host en zone voordat het wachtwoord vertrekt.

### 10.8 Deploy

[`.github/workflows/deploy-site.yml`](../../.github/workflows/deploy-site.yml), bij een push op `main` die de site raakt en manueel (*workflow_dispatch*, alleen `main`), en alleen als `BUNNY_SITE_LIVEGANG_KLAAR` = `ja`:

1. Audit, lint, tests, privacy-guard op de bron, build, site-guard (bron, build en headers) en de browsertests van de site (E1 tot E7).
2. Upload met `scripts/bunny-upload.sh apps/site/dist`: eerst alles wat geen HTML is, dan de pagina's, `index.html` als laatste. Niets wordt verwijderd.
3. Job `controle-live`: L1 (de live `index.html` is de build, tot 10 minuten wachten), L2 (op `/`, `/index.html`, elke pagina uit de sitemap, het CSS-bestand en `/favicon.svg` zijn de headers uit `hosting/site-security-headers.json` aanwezig met dezelfde waarde, en met `--streng` komt er geen verboden extra header mee; op een echt 404-antwoord (`--fout-pad`) gelden die denylist en een body gelijk aan `dist/404.html` (SHA-256, §10.5). Dat is "verwachte headers gelijk plus een denylist", niet letterlijk "exact": de eigen headers van Bunny zoals `Server` en `CDN-Cache` zijn toegestaan, zie spec website §12.3. Verboden: `Set-Cookie`, `NEL`, `Report-To`, `Reporting-Endpoints`, `Link`, `Refresh`, `Speculation-Rules`, `Access-Control-Allow-*`, `Content-Security-Policy-Report-Only`, `Clear-Site-Data`, en een `Alt-Svc` die een andere host noemt (`h3=":443"` mag); faalt L2 daarop, zet dan de Bunny-functie of Edge Rule uit die de header toevoegt, bv. Bunny Shield, een bot-challenge of de CORS-optie), L3 (Chrome opent elke pagina en een niet-bestaand pad, en faalt bij één verzoek buiten de eigen host, een CSP-fout of een cookie in de browser na het laden) en, zodra `SITE_URL` = `https://binnenzak.be`, L4 (301 van `www`, `http` → `https`).

### 10.9 Rollback

- **Gewone weg:** `git revert` van de foute commit op `main` (via een PR). De deploy uploadt dan de vorige versie; oude assets staan er nog.
- **Een verwijderde pagina blijft live:** de upload verwijdert niets. Wis een pagina die uit de bron verdwenen is manueel in *Storage Zone `binnenzak-site` → File Manager*, en wacht 5 minuten (cache).
- **Iets klopt live niet** (headers, een verzoek buiten de eigen host, logging weer aan): zet `BUNNY_SITE_LIVEGANG_KLAAR` op `nee`, herstel de instelling in de Pull Zone en draai de workflow opnieuw. In het uiterste geval: verwijder de hostnamen uit de Pull Zone, dan is de site onbereikbaar. De app staat in een andere Pull Zone en merkt daar niets van.

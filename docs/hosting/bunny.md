# Hosting op Bunny.net

> De app draait op **Bunny.net** (BunnyWay d.o.o., Slovenië): opslag in een Storage Zone, levering via een Pull Zone (CDN) met alleen servers in de EU/EER. Keuze en toets: [B-23](../specs/beslissingen.md), [ADR-0010](../adr/0010-europese-leveranciers.md), [leveranciersregister](../specs/leveranciers.md). Uitvoering: [#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2).
>
> Legende: ✅ aangetoond · ⏳ te verifiëren · ❌ niet voldaan

Dit document is de handleiding voor wie de Pull Zone instelt of nakijkt. De **headers** staan als data in [`hosting/security-headers.json`](../../hosting/security-headers.json): dat bestand is de enige bron. De Edge Rules hieronder zijn er een letterlijke kopie van. `src/securityHeaders.test.ts` faalt zodra dit document afwijkt van de JSON, en na elke deploy vergelijkt de job `controle-live` de live headers met de JSON.

**Tweede laag:** de build zet dezelfde CSP ook als `<meta http-equiv="Content-Security-Policy">` in `index.html`, meteen na `<meta charset>` (`vite.config.ts`, `cspMeta`). Ontbreekt of verschilt een Edge Rule, dan blijven `connect-src`, `script-src`, `style-src`, `object-src`, `base-uri` en de rest toch gelden. Alleen `frame-ancestors` werkt niet in een meta-tag; daarvoor blijven de header en `X-Frame-Options` (Edge Rules 1 en 4) nodig. CI en de deploy controleren de meta-tag vóór de upload (`npm run headers:build`), en Playwright test dat een fetch zonder CSP-header nog altijd geblokkeerd wordt.

## 0. Voorwaarden vóór de livegang

Een upload naar de Storage Zone staat meteen publiek op `https://binnenzak.b-cdn.net`, ook zonder CNAME. Daarom zijn er twee poorten.

**Poort 1: vóór de eerste upload.** De deploy uploadt niets zolang de repo-variabele `BUNNY_LIVEGANG_KLAAR` niet exact `ja` is (`deploy.yml`, job `build-and-deploy`; `src/deployWorkflow.test.ts` bewaakt dat). Een merge op `main` geeft dan alleen een waarschuwing in de job `poort-livegang`. Zet de variabele pas als **alles** hieronder afgevinkt is, met datum en initialen in de PR of het issue:

- [ ] Environment `production` bestaat, is beperkt tot de branch `main` en bevat het secret `BUNNY_STORAGE_PASSWORD` als environment-secret (§4).
- [ ] Edge Rules 1 tot en met 10 aangemaakt (§2).
- [ ] Routingfilter alleen EU/EER, met screenshot (§3).
- [ ] Logging **uit** (niet *geanonimiseerd*) en permanente logopslag uit, met screenshot (§3, §6).
- [ ] Daarna: repo-variabele `BUNNY_LIVEGANG_KLAAR` = `ja` (§4), en *Run workflow* op `main`.

**Poort 2: vóór de CNAME van `app.binnenzak.be` naar Bunny.**

- [ ] Na de eerste upload is `npm run headers:controleer -- https://binnenzak.b-cdn.net --pad /vite.svg` groen.
- [ ] Na de CNAME en SSL: zet de repo-variabele `APP_URL` op `https://app.binnenzak.be`. Tot dan controleert de job `controle-live` het Bunny-domein `https://binnenzak.b-cdn.net`.

Wordt de logging ooit weer aangezet zonder nieuwe beslissing (§6), of verandert de routingfilter, zet `BUNNY_LIVEGANG_KLAAR` dan meteen terug op `nee`. Dat stopt nieuwe uploads; wat al online staat, blijft staan tot de instelling hersteld is.

### Voorwaarden om #2 af te sluiten

- [ ] Alles uit §0, plus de rest van de controlelijst in §3 (CNAME, scores van de scanners).
- [ ] Vercel volledig uitgefaseerd volgens §8, uiterlijk op **2026-12-31**.

**Geen voorwaarde voor #2** (besluit PO, 2026-12-14): het schriftelijke antwoord van Bunny op Q-03 vraag 4 (operationele logs, bewaartermijn, locatie). De app levert alleen code, en met de logging uit en een routingfilter op de EU blijft het risico klein. Het antwoord is wel een voorwaarde voor de DPIA ([#32](https://github.com/TimVanOnckelen/gezinsplan/issues/32)) en voor de licentie-API. De ⏳ in §6 blijven daarom staan tot het antwoord er is.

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

## 2. Edge Rules (manueel aan te maken in de Pull Zone)

De headers worden niet via de API gezet: dat vraagt een account-API-sleutel, en die mag niet in CI (register, "Toegang vanuit CI"). Maak de regels daarom manueel aan in *Pull Zone `binnenzak` → Edge Rules → Add Edge Rule*. Kopieer elke waarde **letterlijk** uit de codeblokken (geen regeleinden, geen extra spaties).

Elke regel heeft één actie. Laat *Trigger matching type* op **Match Any** staan, behalve waar anders vermeld.

### Security-headers (gelden voor elk antwoord)

Trigger voor regels 1 tot en met 7: **Request URL** met patroon `*`.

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

### Cache (per pad)

Actie *Set Response Header*, naam `Cache-Control`. Zet bij elke regel beide hostnamen in de trigger, zodat ook `binnenzak.b-cdn.net` hetzelfde antwoordt.

8. **index.html en `/`**: altijd opnieuw valideren, zodat een nieuwe deploy meteen zichtbaar is. Trigger *Request URL*, Match Any: `https://app.binnenzak.be/`, `https://app.binnenzak.be/index.html`, `https://binnenzak.b-cdn.net/`, `https://binnenzak.b-cdn.net/index.html`. Waarde:
   ```
   no-cache
   ```
9. **Gehashte bestanden** (`/assets/`): de naam verandert bij elke wijziging, dus ze mogen een jaar in de cache. Trigger *Request URL*: `*/assets/*`. Waarde:
   ```
   public, max-age=31536000, immutable
   ```
10. **Al de rest** (`/vite.svg`, `/images/…`): korte cache, want die namen veranderen niet en we purgen niet. Trigger *Request URL*, **Match None**: dezelfde vier URL's als regel 8 en `*/assets/*`. Waarde:
    ```
    public, max-age=300
    ```

### Instellingen van de Pull Zone die de headers of de bestanden raken

| Instelling | Waarde | Waarom |
|---|---|---|
| Force SSL | **aan** | Geen enkele pagina over http. |
| HSTS-optie van Bunny (als die er is) | **uit** | HSTS komt uit regel 2. Twee bronnen geven een dubbele header, en `controle-live` faalt dan. |
| Bunny Optimizer (minify, afbeeldingen) | **uit** | Mag de uitgeleverde bestanden niet wijzigen: anders klopt de vergelijking met de release-checksums niet meer, en een proxy die code aanpast, is net wat ADR-0001 uitsluit. |
| CORS-headers toevoegen | **uit** | De app heeft geen CORS nodig. |
| Perma-Cache, Origin Shield buiten de EU | **uit** | Verwerking enkel in de EU (E3). |
| Browser cache expiration | Laat de waarde van de origin of de Edge Rules gelden | Regels 8 tot 10 bepalen `Cache-Control`. ⏳ Na de livegang nakijken of Bunny geen eigen `Cache-Control` toevoegt (`controle-live` meldt het). |

⏳ Niet geweten: hoeveel Edge Rules het plan van Bunny toelaat, en of Edge Rules ook gelden voor de foutpagina (404). Kijk dat na bij het aanmaken; `controle-live` controleert alleen antwoorden met status 200.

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

1. Dezelfde controles als CI: audit, lint, tests, privacy-guard op de bron, de CSP-test in Chrome (Playwright), build, privacy-guard op de build, en de meta-CSP in de build (`npm run headers:build`).
2. Upload met `curl` naar de Storage API (`PUT https://storage.bunnycdn.com/binnenzak/<pad>`), met de SHA-256 in de header `Checksum`. Eerst alle bestanden behalve `index.html`, daarna `index.html`. Zo verwijst de live index nooit naar assets die er nog niet staan.
3. Oude gehashte bestanden in `/assets/` blijven staan, voor wie nog een oudere `index.html` in de cache heeft. De Storage Zone groeit dus langzaam; opruimen kan manueel.
4. Geen purge van de CDN-cache: daarvoor is een account-API-sleutel nodig. `index.html` heeft `no-cache` (regel 8). ⏳ Na de eerste deploy nakijken of Bunny de edge-cache van een bestand zelf leegmaakt bij een upload naar de Storage Zone; de stap *De live index.html is de nieuwe* in `controle-live` faalt als dat niet zo is.
5. Job `controle-live`: wacht tot `https://app.binnenzak.be/index.html` gelijk is aan de build, en vergelijkt dan de headers van `/`, `/index.html`, een bestand in `/assets/` en `/vite.svg` met `hosting/security-headers.json` (`npm run headers:controleer -- https://app.binnenzak.be`). Een verschil maakt de job rood. Zolang het domein nog niet naar Bunny wijst, is deze job rood; de upload zelf is dan wel gelukt.

## 6. Webserverlogs (DPIA)

De app zelf logt niets naar een server en stuurt geen inhoud naar Bunny (ADR-0001). Bunny ziet alleen wat elke webserver ziet bij het leveren van de bestanden.

**Beslissing voor #2: de logging van de Pull Zone staat uit** tot Bunny vraag 4 van Q-03 schriftelijk beantwoordt. Waarom: zolang we niet weten welk deel van het IP-adres de anonimisering weghaalt, hoe lang de logs bewaard worden en waar, kunnen we E3 (verwerking enkel in de EU, ook logs) niet aantonen en niets zinnigs in de DPIA zetten. In een kleine voorziening kan een gedeeltelijk IP-adres samen met user-agent en tijdstip een begeleider herkenbaar maken. Logging opnieuw aanzetten (bv. met het IP-adres op *Drop*) vraagt een nieuwe beslissing, met de antwoorden van Bunny in deze tabel.

| Vraag | Antwoord | Stand |
|---|---|---|
| Worden er CDN-logs bijgehouden? | **Nee**: logging van de Pull Zone uit (zie hierboven). De deploy uploadt pas als dat met een screenshot aangetoond is (§0, poort 1), zodat er geen bezoekers zijn zolang ze nog aan staat. | ⏳ screenshot (§3), vóór de eerste upload |
| Wat zou er in een CDN-log staan als ze aan stond? | Per request: tijdstip, URL-pad, status, bytes, cache-status, edge-locatie, user-agent, referer, landcode en het IP-adres van de bezoeker. | ⏳ exacte velden bevestigen (Q-03 vraag 4) |
| Staat er inhoud van plannen in? | **Nee.** De app heeft geen routes of querystrings met inhoud: elke URL is een vast bestand (`/`, `/index.html`, `/assets/…`). Het plan blijft in de browser. | ✅ volgt uit de code |
| Staan er namen of e-mailadressen in? | Nee: de app heeft geen account en stuurt geen formulieren (`form-action 'none'`). | ✅ volgt uit de code |
| Anonimisering van het IP-adres | N.v.t. zolang de logging uit staat. Welk deel van het IP-adres de standaardanonimisering weghaalt, is niet bevestigd; daarom staat ze niet aan. | ⏳ Q-03 vraag 4 |
| Bewaartermijn | Geen CDN-logs van bezoekers, dus geen bewaartermijn. Niet bekend: of Bunny los daarvan operationele logs (misbruik, facturatie) bijhoudt, en hoe lang. | ⏳ Q-03 vraag 4 |
| Locatie van de logs | Geen CDN-logs. Voor eventuele operationele logs: niet bekend (verwacht: EU). | ⏳ Q-03 vraag 4 |
| Permanente logopslag (export naar een Storage Zone) | **Uit.** | ⏳ screenshot (§3) |
| Logs van de Storage Zone | De uploads komen van GitHub-runners (CI), niet van eindgebruikers. Of Bunny die apart logt, is niet bekend. | ⏳ Q-03 vraag 4 |
| Wie heeft toegang? | Het Bunny-account van de PO. Bunny zelf: zie E2 in het register. | ⏳ Q-03 vraag 1 |

Werk deze tabel bij zodra Bunny vraag 4 beantwoordt, en neem ze over in de DPIA ([#32](https://github.com/TimVanOnckelen/gezinsplan/issues/32)).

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

- `script-src` en `frame-src` voor Google en Microsoft (architectuur §8.1): komen samen met de connectors en SSO.
- `includeSubDomains` en `preload` in HSTS: niet omkeerbaar op korte termijn en raken andere subdomeinen.
- Een CSP-rapportage-endpoint (`report-to`): zou een extra dienst of extra verkeer betekenen.
- Preview-deploys per PR.
- Edge Rules automatisch aanmaken via de API: vraagt een account-API-sleutel in CI.

# Hosting op Bunny.net

> De app draait op **Bunny.net** (BunnyWay d.o.o., Slovenië): opslag in een Storage Zone, levering via een Pull Zone (CDN) met alleen servers in de EU/EER. Keuze en toets: [B-23](../specs/beslissingen.md), [ADR-0010](../adr/0010-europese-leveranciers.md), [leveranciersregister](../specs/leveranciers.md). Uitvoering: [#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2).
>
> Legende: ✅ aangetoond · ⏳ te verifiëren · ❌ niet voldaan

Dit document is de handleiding voor wie de Pull Zone instelt of nakijkt. De **headers** staan als data in [`hosting/security-headers.json`](../../hosting/security-headers.json): dat bestand is de enige bron. De Edge Rules hieronder zijn er een letterlijke kopie van. `src/securityHeaders.test.ts` faalt zodra dit document afwijkt van de JSON, en na elke deploy vergelijkt de job `controle-live` de live headers met de JSON.

## 1. Opzet

| Onderdeel | Instelling | Stand |
|---|---|---|
| Storage Zone | `binnenzak`, hoofdregio Falkenstein (DE), **geen** replicatieregio's buiten de EU | ✅ ingesteld door de PO (2026-12-14) |
| Upload-host | `storage.bunnycdn.com` (hoort bij Falkenstein) | ✅ |
| Pull Zone | `binnenzak.b-cdn.net`, origin = Storage Zone `binnenzak` | ✅ ingesteld door de PO (2026-12-14) |
| Routingfilter | Alleen EU/EER (zie §3) | ⏳ screenshot na de livegang |
| Logging | Geanonimiseerd (zie §6) | ⏳ screenshot na de livegang |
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
- [ ] *Pull Zone → Logging*: logging **uit**, of **geanonimiseerd** (zie §6). Permanente logopslag uit. ⏳ screenshot
- [ ] *Storage Zone → Replication*: geen regio's buiten de EU. ⏳ screenshot
- [ ] `dig +short CNAME app.binnenzak.be` geeft `binnenzak.b-cdn.net.` ⏳
- [ ] Mozilla Observatory en securityheaders.com op `https://app.binnenzak.be` geven minstens **A**. ⏳ link of screenshot in de PR

## 4. GitHub

| Soort | Naam | Waarde |
|---|---|---|
| Variabele | `BUNNY_STORAGE_ZONE` | `binnenzak` |
| Variabele | `BUNNY_STORAGE_HOST` | `storage.bunnycdn.com` |
| Secret | `BUNNY_STORAGE_PASSWORD` | Het wachtwoord van de Storage Zone (*Storage Zone → FTP & API Access → Password*). **Nooit** de API-sleutel van het account. |

Aanbevolen: zet het secret als **environment-secret** van de environment `production` (*Settings → Environments → production*), en beperk die environment tot de branch `main`. Dan bestaat het secret alleen in de deploy-job. De workflow gebruikt `environment: production`.

De workflow controleert dat `BUNNY_STORAGE_HOST` een storage-host van Bunny is en `BUNNY_STORAGE_ZONE` een geldige naam, voordat het wachtwoord vertrekt.

Na de overstap (menselijke stap): de secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` en `VERCEL_PROJECT_ID` verwijderen.

## 5. Deploy

[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml), bij elke push op `main` en manueel (*workflow_dispatch*):

1. Dezelfde controles als CI: audit, lint, tests, privacy-guard op de bron, de CSP-test in Chrome (Playwright), build, privacy-guard op de build.
2. Upload met `curl` naar de Storage API (`PUT https://storage.bunnycdn.com/binnenzak/<pad>`), met de SHA-256 in de header `Checksum`. Eerst alle bestanden behalve `index.html`, daarna `index.html`. Zo verwijst de live index nooit naar assets die er nog niet staan.
3. Oude gehashte bestanden in `/assets/` blijven staan, voor wie nog een oudere `index.html` in de cache heeft. De Storage Zone groeit dus langzaam; opruimen kan manueel.
4. Geen purge van de CDN-cache: daarvoor is een account-API-sleutel nodig. `index.html` heeft `no-cache` (regel 8). ⏳ Na de eerste deploy nakijken of Bunny de edge-cache van een bestand zelf leegmaakt bij een upload naar de Storage Zone; de stap *De live index.html is de nieuwe* in `controle-live` faalt als dat niet zo is.
5. Job `controle-live`: wacht tot `https://app.binnenzak.be/index.html` gelijk is aan de build, en vergelijkt dan de headers van `/`, `/index.html`, een bestand in `/assets/` en `/vite.svg` met `hosting/security-headers.json` (`npm run headers:controleer -- https://app.binnenzak.be`). Een verschil maakt de job rood. Zolang het domein nog niet naar Bunny wijst, is deze job rood; de upload zelf is dan wel gelukt.

## 6. Webserverlogs (DPIA)

De app zelf logt niets naar een server en stuurt geen inhoud naar Bunny (ADR-0001). Bunny ziet alleen wat elke webserver ziet bij het leveren van de bestanden.

| Vraag | Antwoord | Stand |
|---|---|---|
| Wat komt er in een CDN-log? | Per request: tijdstip, URL-pad, status, bytes, cache-status, edge-locatie, user-agent, referer, landcode en het IP-adres van de bezoeker (geanonimiseerd, zie hieronder). | ⏳ exacte velden bevestigen (Q-03 vraag 4) |
| Staat er inhoud van plannen in? | **Nee.** De app heeft geen routes of querystrings met inhoud: elke URL is een vast bestand (`/`, `/index.html`, `/assets/…`). Het plan blijft in de browser. | ✅ volgt uit de code |
| Staan er namen of e-mailadressen in? | Nee: de app heeft geen account en stuurt geen formulieren (`form-action 'none'`). | ✅ volgt uit de code |
| Anonimisering van het IP-adres | Ingesteld op **geanonimiseerd** (register, 2026-12-14). Voorstel: kies *Drop* (IP-adres helemaal weg) als Bunny die optie biedt, of zet de logging uit. Welk deel van het IP-adres bij de standaardanonimisering verdwijnt, is nog niet bevestigd. | ⏳ Q-03 vraag 4, beslissing PO |
| Bewaartermijn | Niet bekend. | ⏳ Q-03 vraag 4 |
| Locatie van de logs | Niet bekend (verwacht: EU). | ⏳ Q-03 vraag 4 |
| Permanente logopslag (export naar een Storage Zone) | **Uit.** | ⏳ screenshot (§3) |
| Logs van de Storage Zone | De uploads komen van GitHub-runners (CI), niet van eindgebruikers. Of Bunny die apart logt, is niet bekend. | ⏳ Q-03 vraag 4 |
| Wie heeft toegang? | Het Bunny-account van de PO. Bunny zelf: zie E2 in het register. | ⏳ Q-03 vraag 1 |

Werk deze tabel bij zodra Bunny vraag 4 beantwoordt, en neem ze over in de DPIA ([#32](https://github.com/TimVanOnckelen/gezinsplan/issues/32)).

## 7. Rollback

- **Gewone weg:** `git revert` van de foute commit op `main` (via een PR). De deploy uploadt dan de vorige versie. Oude assets staan er nog, dus de rollback is meteen compleet zodra `index.html` vervangen is.
- **Sneller:** *Actions → Build and Deploy to Bunny → Run workflow* op een oudere tag of commit. Beperk je de environment `production` tot `main` (aanbevolen, §4), dan kan dat alleen vanaf `main`; gebruik dan de gewone weg.
- **Bunny onbereikbaar of fout ingesteld:** tijdens de overstap staat de laatste Vercel-deploy nog online. Zet de CNAME bij Vimexx terug zolang het Vercel-project niet opgezegd is. Daarna is de terugval Scaleway (register), met dezelfde headers uit `hosting/security-headers.json`.

## 8. Bewust niet (nog) ingesteld

- `script-src` en `frame-src` voor Google en Microsoft (architectuur §8.1): komen samen met de connectors en SSO.
- `includeSubDomains` en `preload` in HSTS: niet omkeerbaar op korte termijn en raken andere subdomeinen.
- Een CSP-rapportage-endpoint (`report-to`): zou een extra dienst of extra verkeer betekenen.
- Preview-deploys per PR.
- Edge Rules automatisch aanmaken via de API: vraagt een account-API-sleutel in CI.

# Spec: shell en launcher op app.binnenzak.be

- **Status:** Ontwerp, wacht op goedkeuring door de PO of een reviewer (bij [#105](https://github.com/TimVanOnckelen/binnenzak/issues/105)).
- **Gebruikt door:** de launcher en tegels ([#106](https://github.com/TimVanOnckelen/binnenzak/issues/106)), het kiesscherm, aanmelden en licentie in de shell ([#107](https://github.com/TimVanOnckelen/binnenzak/issues/107)), SSO ([#21](https://github.com/TimVanOnckelen/binnenzak/issues/21)) en de tweede app ([#40](https://github.com/TimVanOnckelen/binnenzak/issues/40)).
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0002](../adr/0002-browser-praat-rechtstreeks-met-cloud-via-connectors.md), [ADR-0004](../adr/0004-versleuteling-toestelsleutel-en-passkey.md), [ADR-0005](../adr/0005-licenties-gescheiden-controlevlak-offline-jwt.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [ADR-0014](../adr/0014-publieke-website-aparte-statische-origin.md) (aanvaard), [ADR-0015](../adr/0015-bestandshandles-recente-documenten.md); B-01, B-03, B-05, B-10, B-15, B-23, B-30, B-39, B-40; architectuur §5.4 en §8; specs [`startscherm.md`](startscherm.md), [`licentietoken.md`](licentietoken.md), [`versleuteling.md`](versleuteling.md); [`docs/hosting/bunny.md`](../hosting/bunny.md).
- **Aanvaard:** [ADR-0017](../adr/0017-service-worker-met-eigen-smalle-csp.md) (service worker met een eigen, smalle CSP), door de PO op 2026-12-15 (PR #127). §7 werkt die ADR uit.
- **Beslissingen voor de verhuizing ([#108](https://github.com/TimVanOnckelen/binnenzak/issues/108)):** B-50 (geen SPA-fallback, §1.1), B-51 (smalle doorverwijzing van oude `?sessie=`-links, §1.3), B-52 (WebKit-e2e in CI, §9).

## 0. Samenvatting

- `https://app.binnenzak.be/` wordt de **launcher** (de shell). Gezinsplan verhuist naar `https://app.binnenzak.be/gezinsplan/`. Elke app is één statische pagina met een eigen `index.html`; er zijn geen routes in de client en dus geen SPA-fallback (§1).
- **Dezelfde origin, dus dezelfde opslag.** IndexedDB, `localStorage`, `sessionStorage`, Cache Storage en de toestelsleutel horen bij de origin, niet bij het pad. Een plan dat vandaag in `binnenzak-gezinsplan` staat, vindt Gezinsplan op `/gezinsplan/` zonder migratie terug (§2.4).
- **Het kiesscherm** vraagt één keer: "Aanmelden met je organisatie" of "Gratis, zonder account" (B-10). De keuze staat in `localStorage` (`binnenzak_gebruik`), behalve in de modus `shared` (§3).
- **Aanmelden en licentie** zitten in één module van de shell, `@binnenzak/shell/session`. Alleen die module praat met `login.microsoftonline.com` en `api.binnenzak.be`. Gezinsplan leest het resultaat (aangemeld, `apps`-claim, toestelmodus) via die module, zonder eigen netwerkcode (§4). De eisen van architectuur §5.4 voor `shared` blijven ongewijzigd (§4.5).
- **Tegels** komen uit een vaste registry in de shell, met de statussen `actief`, `binnenkort` en `niet-in-abonnement` (§5).
- **Instellingen**: standaardopslag, thema, de keuze gratis of organisatie en "Alles wissen op dit toestel" (§6).
- **Service worker**: één worker op `/sw.js`, scope `/`, die alleen eigen statische bestanden cachet, en alleen in de modus `personal`. Hij vraagt een eigen CSP voor `/sw.js` (ADR-0017, aanvaard). Gebouwd in #108 (§7).
- **CSP en headers** blijven gelijk, voor elk pad. Geen nieuw extern domein, geen nieuwe gegevensstroom. Een verruiming voor aanmelden komt alleen via #21, de worker-CSP alleen via ADR-0017 (§8).
- **Testplan** in §9.

## 1. Routing

### 1.1 Paden

| Pad | Wat | Bestand in de Storage Zone |
|---|---|---|
| `/` en `/index.html` | Launcher (shell) | `index.html` |
| `/assets/…` | Gehashte bestanden van de shell | `assets/…` |
| `/gezinsplan/` en `/gezinsplan/index.html` | Gezinsplan | `gezinsplan/index.html` |
| `/gezinsplan/assets/…`, `/gezinsplan/images/…` | Bestanden van Gezinsplan | `gezinsplan/assets/…`, `gezinsplan/images/…` |
| `/manifest.webmanifest` | Eén manifest voor de suite (§1.4) | `manifest.webmanifest` |
| `/sw.js` | Service worker (ADR-0017, §7) | `sw.js` |
| `/<app>/` | Een volgende app (#40), zelfde patroon | `<app>/index.html` |

- **De canonieke URL van een app eindigt op `/`** (`/gezinsplan/`). Tegels en links gebruiken altijd die vorm.
- **Geen client-side routes.** De apps zetten geen toestand in het pad, de querystring of de fragment-identifier. Wat een app moet openen, gaat via `sessionStorage` (§2.3, `binnenzak_open`). Zo blijft de belofte in `bunny.md` §6 waar: elke URL is een vast bestand en bevat nooit inhoud of een document-ID.
- **Geen SPA-fallback (B-50).** Een onbekend pad (`/foo`, `/gezinsplan/foo`) geeft een 404, nooit de launcher of een app. Waarom: zonder routes in de client is een fallback overbodig, en een fallback zou een tikfout of een oude link stil op een verkeerde pagina laten landen. Dat vervangt het oorspronkelijke criterium van #108 over "diepe paden via de fallback".
- **Build:** Gezinsplan bouwt met Vite `base: '/gezinsplan/'` naar `dist/gezinsplan/`; de shell bouwt naar `dist/` (zonder `dist/gezinsplan/` leeg te maken). Elke `index.html` krijgt de CSP als meta-tag (`cspMeta`, §8). `npm run build` in de root maakt `dist/` eerst leeg (`prebuild`) en schrijft daarna `dist/sw.js` (`postbuild`, `scripts/maak-sw.mjs`, §7.2).

### 1.2 `/gezinsplan` zonder slash

⏳ **Niet geweten:** of de Pull Zone van Bunny `/gezinsplan/` zelf op `gezinsplan/index.html` laat uitkomen, en wat ze doet met `/gezinsplan` zonder slash. Na te kijken bij het instellen (zelfde poort als `bunny.md` §0), vóór de eerste deploy van de verhuizing.

- **Lukt `/gezinsplan/` niet:** de tegels linken naar `/gezinsplan/index.html`. Dat werkt zonder Edge Rule. Geen rewrite via een derde dienst.
- **`/gezinsplan` zonder slash:** een Edge Rule met een 301 naar `/gezinsplan/` als Bunny dat ondersteunt; anders een 404. Geen enkele bestaande link gebruikt die vorm (de app stond tot nu op `/`), dus een 404 is aanvaardbaar.
- `vite preview` (e2e) draait met `appType: 'mpa'`, zodat een onbekend pad ook daar een 404 geeft en de tests de echte hosting volgen.

### 1.3 Oude links en bladwijzers

- `https://app.binnenzak.be/` en `/index.html` openden tot nu Gezinsplan. Na de verhuizing opent dezelfde URL de launcher. Er is **geen automatische doorverwijzing** naar `/gezinsplan/`, met één uitzondering (B-51, hieronder): de launcher toont bij de eerste start het kiesscherm (§3), of slaat het over als er al een plan staat (B-48), en daarna de tegel Gezinsplan en "Verder met je laatste plan" (§5.3). Het plan is niet weg (§2.4).
- **Uitzondering B-51: oude links met `?sessie=`.** Gezinsplan op `/` herlaadde na het wissen in de modus `shared` naar `./?sessie=<reden>` (`sessionEndedUrl`). Een tabblad met de oude build dat na de deploy herlaadt, of een bladwijzer, komt zo op `/?sessie=…`. De launcher stuurt die **en alleen die** door naar `/gezinsplan/?sessie=<waarde>`, zodat het scherm "Je sessie is beëindigd" blijft verschijnen.
  - Waar: in de JS van de launcher (`apps/shell/src/doorverwijzing.ts`), als eerste stap in `main.tsx`, vóór het lezen van de modus, het wissen en de weergave. Geen Edge Rule: zo is het testbaar in `vite preview`.
  - Strikt: alleen op `/` of `/index.html`; precies één parameter, `sessie`, precies één keer; de waarde exact uit de allowlist `beeindigd`, `tabblad`, `gedeeld` (dezelfde parser als Gezinsplan, `@binnenzak/core` `sessionEnd.ts`). Anders geen navigatie.
  - **Geen open redirect:** de bestemming is altijd het vaste pad `/gezinsplan/?sessie=` plus een waarde uit de allowlist, met `location.replace` op dezelfde origin. Niets uit de URL komt ongefilterd in de bestemming.

  | URL | Resultaat |
  |---|---|
  | `/?sessie=beeindigd` | `/gezinsplan/?sessie=beeindigd` |
  | `/?sessie=tabblad` | `/gezinsplan/?sessie=tabblad` |
  | `/?sessie=gedeeld` | `/gezinsplan/?sessie=gedeeld` |
  | `/index.html?sessie=beeindigd` | `/gezinsplan/?sessie=beeindigd` |
  | `/?sessie=Beeindigd` | Launcher, geen navigatie |
  | `/?sessie=` | Launcher, geen navigatie |
  | `/?sessie=https://evil.example` | Launcher, geen navigatie |
  | `/?sessie=//evil.example` | Launcher, geen navigatie |
  | `/?sessie=%2F%2Fevil` | Launcher, geen navigatie |
  | `/?sessie=beeindigd&sessie=tabblad` | Launcher, geen navigatie |
  | `/?sessie=beeindigd&x=1` | Launcher, geen navigatie |
  | `/?foo=bar` | Launcher, geen navigatie |
  | `/gezinsplan/?sessie=beeindigd` | Geen doorverwijzing; Gezinsplan toont "Je sessie is beëindigd" (in `shared`) |
  | `/bestaat-niet?sessie=beeindigd` | 404 |
  | `/gezinsplan/bestaat-niet` | 404 (B-50) |
  | `/gezinsplan` (zonder slash), live | 301 naar `/gezinsplan/` als Bunny dat kan, anders 404 (§1.2). Niet getest in preview. |
  | Oude `/assets/…`, `/favicon.svg`, `/images/…` | Blijven 200: de deploy verwijdert niets. |
- Een oude `index.html` uit de cache van de browser of van Bunny (hoogstens ±5 minuten, `bunny.md` §2) verwijst naar `/assets/…` van de vorige build. De deploy verwijdert nooit bestanden (`bunny.md` §5), dus die oude index blijft werken tot ze verloopt.
- Plannen op een **andere origin** (bv. een vroegere `*.vercel.app`-URL) zijn niet bereikbaar vanaf `app.binnenzak.be`. Dat volgt uit #2 en valt buiten deze spec.

### 1.4 Geïnstalleerde PWA's en het manifest

- **Vóór #108 was er geen manifest en geen service worker** (de build van Gezinsplan bevatte geen van beide). Er bestaan dus geen geïnstalleerde PWA's van binnenzak om te migreren. Een snelkoppeling of bladwijzer naar `/` opent na de verhuizing de launcher.
- Er komt **één** manifest voor de suite (vervolgissue van #108; tot dan staat het niet in de precache en niet in `controle-live`), `/manifest.webmanifest`: `id: "/"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `lang: "nl-BE"`, eigen iconen (geen externe URL). Beide `index.html`'s linken ernaar. Waarom één: één installatie voor alle apps, één `scope` die `/gezinsplan/` dekt, en geen tweede installatie met dezelfde opslag.
- `file_handlers` voor `.binnenzak` (B-20) valt buiten deze spec.
- ⏳ **Niet geweten:** of Chrome en Edge zonder service worker de installatieknop tonen (Chrome eist sinds 2023 geen fetch-handler meer, maar dat is per versie na te kijken). Op iOS werkt "Zet op beginscherm" zonder worker. Installeerbaar zijn is geen eis van deze spec.

## 2. Opslag

### 2.1 Principe

- Alle opslag staat op de origin `https://app.binnenzak.be`. Het pad speelt geen rol: IndexedDB, `localStorage`, `sessionStorage` en Cache Storage zijn per origin. De passkey (laag 2) gebruikt `rpId = location.hostname` (`packages/core/src/crypto/passkey.ts`), dus ook die verandert niet.
- **Per app** (`<app>` = de app-ID, bv. `gezinsplan`): de databases `binnenzak-<app>` en `binnenzak-<app>-sleutels`, en `localStorage`-sleutels met het voorvoegsel `<app>_`. Alleen die app leest en schrijft ze. **De shell opent nooit de database van een app**, ook niet om een titel te tonen.
- **Gedeeld** (shell en alle apps): de database `binnenzak-recent` (B-30) en de sleutels met het voorvoegsel `binnenzak_` in de tabel hieronder. Gedeelde opslag bevat **nooit** inhoud, titels, namen of e-mailadressen: alleen vaste waarden, ID's en tijdstippen.

### 2.2 Wat waar staat

| Opslag | Sleutel of database | Waarde | Van | `personal` | `shared` | Nieuw? |
|---|---|---|---|---|---|---|
| IndexedDB | `binnenzak-gezinsplan` (stores `documents`, `backups`, `meta`) | Plan en kopieën, versleuteld (ADR-0004); meta `current` = document-UUID | Gezinsplan | ja | nee (alleen geheugen) | bestaat |
| IndexedDB | `binnenzak-gezinsplan-sleutels` | Toestelsleutel (`CryptoKey`) | Gezinsplan | ja | nee | bestaat |
| IndexedDB | `binnenzak-recent` | Recente verwijzingen zonder titel (B-30) | gedeeld | ja | nee | bestaat |
| localStorage | `gezinsplan_page_size`, `gezinsplan_page_orientation`, `gezinsplan_backup_since` | Instellingen en één tijdstip | Gezinsplan | ja | nee | bestaat |
| localStorage | `binnenzak_license_token` | Licentietoken (JWT) | gedeeld (§4) | ja | nee (geheugen) | bestaat |
| localStorage | `binnenzak_gebruik` | `"gratis"` of `"organisatie"` | gedeeld (§3) | ja | nee | **nieuw** |
| localStorage | `binnenzak_thema` | `"licht"`, `"donker"` of `"systeem"` | gedeeld (§6) | ja | nee | **nieuw** |
| localStorage | `binnenzak_opslag` | `"toestel"`, of een connector-ID (`"onedrive"`, `"sharepoint"`) | gedeeld (§6) | ja | nee | **nieuw** |
| localStorage of sessionStorage | MSAL-cache (`msal.*`, sleutels van MSAL zelf) | Tokens en account | gedeeld (§4) | localStorage | sessionStorage | bij #21 |
| sessionStorage | `binnenzak_device_shared` | Markering: de licentie legde `shared` op | gedeeld | ja | ja | bestaat |
| sessionStorage | `binnenzak_gezinsplan_passkey_uit` | Vlag (#12) | Gezinsplan | ja | ja | bestaat |
| sessionStorage | `binnenzak_open` | `{"app":"gezinsplan","key":"<uuid>"}` (§2.3) | gedeeld | ja | nee | **nieuw** |
| sessionStorage | `binnenzak_terug` | Een app-ID uit de registry (§4.3) | gedeeld | ja | ja | **nieuw** |
| sessionStorage | `binnenzak_laatst_actief` | ISO-tijdstip (§4.5, voorstel) | gedeeld | nee | ja | **nieuw**, bij #107 |
| Cache Storage | `binnenzak-shell-<buildId>` | Eigen statische bestanden (§7) | service worker | ja | nee | **nieuw**, #108 |

**Regels:**
1. Een nieuwe gedeelde sleutel krijgt het voorvoegsel `binnenzak_` (of `binnenzak-` voor een database), staat in deze tabel en in de cookieverklaring (`InfoDialog`), en bevat een vaste waarde, een ID of een tijdstip. Een sleutel met inhoud of namen vraagt een aanpassing van deze spec **en** van [`versleuteling.md`](versleuteling.md) §3.5.
2. Elke lezer valideert de waarde tegen de allowlist van die sleutel. Een onbekende waarde telt als "niet gezet" en wordt overschreven; ze wordt nooit gelogd.
3. De nieuwe sleutels zijn onversleuteld, zoals de bestaande instellingen en meta-sleutels (`versleuteling.md` §3.5: "alleen ID's en vlaggen"). De build (#106/#107) voegt ze toe aan de lijst in `versleuteling.md` §12 (voor de DPIA, #32).

### 2.3 Overdracht van shell naar app (`binnenzak_open`)

Een recente verwijzing in de launcher openen (§5.3):
1. De shell schrijft `sessionStorage.binnenzak_open = {"app":"gezinsplan","key":"<uuid>"}` en navigeert in **hetzelfde tabblad** naar `/gezinsplan/`.
2. Gezinsplan leest de sleutel **één keer** bij de start, verwijdert ze meteen, en controleert: `app` is de eigen app-ID, `key` is een UUID (`isUuid`). Anders negeert ze de waarde.
3. Gezinsplan opent dat document uit de eigen opslag (zoals "Verder met je laatste plan", startscherm §5.4). Bestaat het niet meer, dan het startscherm met de neutrale melding van startscherm §10, zonder titel of ID in de tekst.

Waarom `sessionStorage` en niet de URL: zo komt er geen document-ID in de adresbalk, de geschiedenis of een request naar Bunny. In de modus `shared` bestaat er geen recente lijst, dus ook geen overdracht.

### 2.4 Voorbeeld: een bestaand plan blijft vindbaar na de verhuizing

Vandaag, op `https://app.binnenzak.be/` (Gezinsplan op `/`), staat een plan zo:

| Waar | Naam | Sleutel | Waarde |
|---|---|---|---|
| IndexedDB | `binnenzak-gezinsplan`, store `meta` | `current` | `"3f2c9a1e-7b4d-4c8e-9f10-2a6b5c4d3e21"` |
| IndexedDB | `binnenzak-gezinsplan`, store `documents` | `3f2c9a1e-7b4d-4c8e-9f10-2a6b5c4d3e21` | `{ id, name: "gezinsplan", text: <versleuteld record>, etag, updatedAt }` |
| IndexedDB | `binnenzak-gezinsplan-sleutels`, store `keys` | (de toestelsleutel) | `CryptoKey`, niet exporteerbaar |
| IndexedDB | `binnenzak-recent`, store `refs` | `gezinsplan:indexeddb:3f2c9a1e-…` | `{ app: "gezinsplan", kind: "indexeddb", key: "3f2c9a1e-…", at }` |

Na de verhuizing opent de gebruiker `https://app.binnenzak.be/gezinsplan/`. De origin (`https` + `app.binnenzak.be` + poort 443) is dezelfde, dus:
1. `databaseName('gezinsplan')` geeft nog altijd `binnenzak-gezinsplan` (`packages/connectors/src/indexeddb.ts`). De app leest meta `current` → `3f2c9a1e-…` en opent dat document.
2. `keyDatabaseName('gezinsplan')` geeft `binnenzak-gezinsplan-sleutels`; de toestelsleutel ontsleutelt het record zoals voordien. Met een passkey blijft `rpId` gelijk (`app.binnenzak.be`).
3. In de launcher op `/` leest `createRecentStore({ app: 'gezinsplan' })` dezelfde verwijzing uit `binnenzak-recent` en toont "Gezinsplan, laatst geopend op …".

Er is **geen migratie**: geen databasenaam, store of sleutel verandert. Een plan van vóór #11 (`localStorage.gezinsplan_document`) verhuist bij de eerste start op `/gezinsplan/` zoals vandaag naar IndexedDB (`storageMigration.ts`), want ook `localStorage` is per origin. De e2e-test V1 en V2 (§9) bewijzen dat.

**Wat dit zou breken (en dus verboden is):** een andere databasenaam per pad, een andere `APP_ID`, of Gezinsplan op een andere (sub)domeinnaam. Zo'n wijziging vraagt een migratie en een nieuwe spec.

### 2.5 Wissen

Er is **één** soort wissen voor de gebruiker: "Alles wissen op dit toestel" = `wipeOrigin` (`packages/core/src/wipe.ts`). Dat wist alle databases van de origin (`indexedDB.databases()` plus de bekende namen van alle apps uit de registry, §5.1), `localStorage`, `sessionStorage`, Cache Storage en de registratie van de service worker (stap `service-worker`, ADR-0017).
- De knop staat in de instellingen van de shell (§6) en blijft in Gezinsplan (bestaande knop "Gegevens van dit toestel wissen"). Beide doen hetzelfde. De tekst zegt dat **alle binnenzak-apps op dit toestel** gewist worden, ook de aanmelding; bestanden van de gebruiker en de cloud van de organisatie blijven onaangeroerd.
- Waarom geen wissen per app: één regel is eenvoudiger uit te leggen (ADR-0007 punt 4) en te testen. Per app wissen kan later, met een eigen spec.
- In de modus `shared` wist `wipeOrigin` zoals vandaag: bij de start (restanten), bij afmelden en na inactiviteit (§4.5).
- De passkey-modus gaat verloren bij wissen (B-44); de bestaande waarschuwing blijft.

## 3. Kiesscherm

### 3.1 Wanneer

De shell toont het kiesscherm als **alle** volgende waar zijn:
- `binnenzak_gebruik` is niet gezet (of ongeldig);
- er is geen aangemelde account in de MSAL-cache (§4);
- de shell verwerkt geen terugkeer van een aanmelding (`handleRedirectPromise`).

Anders toont de shell meteen de launcher. Een app (`/gezinsplan/`) toont het kiesscherm **nooit**: zonder keuze gedraagt ze zich als gratis (B-10, `GRATIS` in `license.ts`). Zo werkt een directe link naar een app altijd.

### 3.2 De keuzes

| Keuze | Wat er gebeurt | Netwerk |
|---|---|---|
| **"Aanmelden met je organisatie"** | Start de aanmelding (§4.3). Na succes: `binnenzak_gebruik = "organisatie"`. Zolang #21 niet klaar is: uitgeschakeld met de tekst "binnenkort" (als tekst, niet alleen visueel). | Ja, alleen naar `login.microsoftonline.com` en daarna `api.binnenzak.be` (§4) |
| **"Gratis, zonder account"** | `binnenzak_gebruik = "gratis"`, launcher zonder login en zonder cloud-connectors (B-10). | **Geen enkel verzoek** |

Voorgestelde i18n-sleutels: `shell.kies.titel`, `shell.kies.organisatie`, `shell.kies.organisatieUitleg`, `shell.kies.gratis`, `shell.kies.gratisUitleg`, `shell.kies.binnenkort`. De teksten zelf schrijft #107; ze noemen geen merknaam van een cloud behalve "Microsoft 365" in de uitleg bij aanmelden.

### 3.3 Waar de keuze staat

- `personal`: `localStorage.binnenzak_gebruik`.
- `shared` (uit de build, of later uit de licentie): **nergens**, alleen in het geheugen van de pagina (#107: "behalve in `shared`, waar niets lokaal staat"). Gevolg: wie in `shared` "Gratis" kiest en de launcher herlaadt, ziet het kiesscherm opnieuw. Wie aangemeld is, niet: dan zegt de MSAL-cache in `sessionStorage` genoeg (§3.1).
- De waarde is geen persoonsgegeven en geen inhoud.

### 3.4 Later alsnog aanmelden

Via de instellingen (§6) of het kiesscherm na afmelden:
1. **Lokale plannen blijven waar ze zijn.** Aanmelden verplaatst niets automatisch naar de cloud. Openen en exporteren blijft altijd mogelijk (ADR-0005). "Bewaren in OneDrive" voor een bestaand plan hoort bij de connectors (#22) en valt buiten deze spec.
2. **Risico op verlies:** legt de licentie na het aanmelden `deviceMode: "shared"` op, dan wist de app meteen alles op het toestel (ADR-0007, bestaand gedrag in `deviceMode.ts`), dus ook de gratis plannen. Daarom toont de shell **vóór** het aanmelden, als `binnenzak-gezinsplan` (of een andere app-database) bestaat, een waarschuwing met de keuze "Eerst mijn plannen als bestand bewaren" (opent de app) of "Toch aanmelden". Zie open vraag 2 (§11).
3. **Afmelden** in `personal` (§4.4) zet `binnenzak_gebruik` terug op niet gezet, zodat het kiesscherm terugkomt. Plannen blijven staan. Zo kan een organisatiegebruiker in alleen-lezen verder in de gratis versie (B-40).
4. Van "organisatie" naar "gratis" overschakelen = afmelden.

## 4. Aanmelden en licentie samen in de shell

### 4.1 Wie bezit wat

De shell en de apps zijn aparte pagina's: een klik op een tegel laadt een nieuw document. Eén MSAL-instantie in het geheugen kan dus niet gedeeld worden. Wat wel gedeeld wordt, is **de code en de cache op de origin**:

- **Eén module: `@binnenzak/shell/session`** (`apps/shell/src/session/`, als subpad-export van het bestaande pakket `@binnenzak/shell`). Ze bevat de MSAL-configuratie, de aanmelding, de licentiesessie (de code die nu in `apps/gezinsplan/src/license.ts` `createAppLicenseSession` staat) en de toestelmodus uit de licentie.
- **Alleen deze module** importeert `@azure/msal-browser` en roept `fetchLicenseToken` aan. Een lint-regel (of de privacy guard) faalt als een app dat zelf doet (§9, U6).
- Elke pagina (shell of app) die de module laadt, maakt haar eigen MSAL-instantie uit **dezelfde cache** op de origin. Daardoor is er geen tweede login: de app vindt de account en de tokens die de shell bij het aanmelden in de cache zette.
- **De interactieve aanmelding gebeurt alleen in de shell** (redirect naar en van `/`, §4.3). Een app start nooit zelf een interactieve login.
- De licentie-token-cache (`binnenzak_license_token`, of het geheugen in `shared`) en de verificatie met de meegebouwde JWKS (`@binnenzak/license`) blijven zoals in `licentietoken.md`. De vernieuwing (bij de start en hoogstens om de 12 uur, §5.4 van die spec) draait in de module, op de pagina die open staat.

### 4.2 Wat een app krijgt

```ts
// @binnenzak/shell/session (voorstel; #107 legt de exacte vorm vast)
export type Gebruik = 'gratis' | 'organisatie'

export interface ShellSession {
  gebruik: Gebruik                     // zonder keuze: 'gratis' (B-10)
  aangemeld: boolean
  license: LicenseSnapshot | null      // uit @binnenzak/license; null bij gratis
  deviceMode: 'personal' | 'shared'    // build-beleid gecombineerd met de licentie; shared wint
  appStatus(app: string): 'actief' | 'niet-in-abonnement'   // uit de claim `apps` (§5.2)
}

export function startSession(opts: { app: string }): Promise<ShellSession>
export function subscribe(listener: (s: ShellSession) => void): () => void
/** Stil, uit de cache; gooit `aanmelden-nodig` als interactie nodig is. Voor de connectors (#22). */
export function getAccessToken(scopes: readonly GraphScope[]): Promise<string>
/** Naar de shell om aan te melden, met terugkeer naar deze app (§4.3). */
export function naarAanmelden(app: string): void
export function afmelden(): Promise<void>
```

- `GraphScope` is een vaste unie (`'Files.ReadWrite.AppFolder'`, `'Sites.Selected'`, ADR-0002), geen vrije string.
- Wijzigingen (afmelden, wissen, nieuwe licentiestate) gaan tussen tabbladen via het `BroadcastChannel` `gezinsplan-sessie` (`SESSION_CHANNEL` in `@binnenzak/core/sessionChannel`). Dat kanaal blijft binnen de browser en de origin: geen netwerk. Berichten bevatten alleen een vast type, geen token, ID of naam: `beeindigd` (afmelden of wissen in de modus `shared`) en `gedeeld` (de licentie legt `shared` op). Een `beeindigd` wordt in `personal` genegeerd, zodat een vals bericht geen plannen wist. Activiteit gaat nooit over het kanaal (B-46).
- Gezinsplan vervangt `useOrganisationLicense`/`createAppLicenseSession` door `startSession({ app: 'gezinsplan' })` en geeft het resultaat aan de bestaande `LicenseContext` (via `toAppLicense`). De bestaande regels voor `active`, `grace`, `readonly`, B-39 en de meldingen blijven ongewijzigd.

### 4.3 De aanmelding (redirect, geen popup)

1. De shell roept `loginRedirect` aan met **redirect-URI `https://app.binnenzak.be/`** (één URI, ook als een app om aanmelden vroeg). Waarom een redirect en geen popup: een popup verdraagt `Cross-Origin-Opener-Policy: same-origin` niet zonder aanpassing (architectuur §8.1); een redirect wel, zonder iets aan de headers te veranderen.
2. **Response mode `fragment`**: de autorisatiecode komt na `#`, dus nooit in een request naar Bunny. ⏳ Na te kijken bij #21 welke standaard de gekozen MSAL-versie gebruikt; `fragment` wordt expliciet gezet.
3. Terug op `/` verwerkt de shell `handleRedirectPromise`, haalt de licentietoken (`POST https://api.binnenzak.be/v1/token`, alleen met het SSO-token, zonder body, `licentietoken.md` §6) en zet `binnenzak_gebruik = "organisatie"` (niet in `shared`).
4. Vroeg een app om aanmelden (`naarAanmelden('gezinsplan')`), dan staat `sessionStorage.binnenzak_terug = "gezinsplan"`. Na de aanmelding leest de shell die waarde één keer, controleert ze tegen de registry (§5.1) en navigeert naar het pad uit de registry. Een onbekende waarde: blijf op de launcher. **Geen open redirect**: de bestemming komt nooit uit de URL of uit vrije tekst.
5. In `shared` meldt de shell aan met `prompt: "login"`, zodat een open Entra-sessie van een vorige gebruiker in dezelfde browser niet stil hergebruikt wordt (§10).
6. **Waarschuwing voor de app:** in `shared` staat het plan alleen in het geheugen. Navigeren naar de shell verliest wat niet bewaard is. Een app roept `naarAanmelden` daarom nooit automatisch aan, maar toont een melding met een knop; in `shared` vraagt die eerst om het plan te bewaren (cloud of bestand).

### 4.4 Afmelden

- `personal`: MSAL-cache wissen (`clearCache`), `binnenzak_license_token` en `binnenzak_gebruik` verwijderen, geen bericht op het kanaal (andere tabbladen in `personal` hoeven niets te wissen). Plannen blijven staan. Of ook de Entra-sessie beëindigd wordt (`logoutRedirect`), beslist #21.
- `shared`: `logoutRedirect` (beëindigt ook de sessie bij Entra in deze browser) met `postLogoutRedirectUri` `https://app.binnenzak.be/`, voorafgegaan door `wipeOrigin` mét `sessionStorage`. Zo blijft er niets in de browser en kan de volgende gebruiker niet stil verder als de vorige.

### 4.5 De eisen van architectuur §5.4 blijven gelden

| Eis (architectuur §5.4, ADR-0007, B-01) | Hoe ze blijft gelden met de shell |
|---|---|
| In `shared` staat de MSAL-cache in `sessionStorage`, nooit in `localStorage`. | De module kiest `cacheLocation` op basis van `deviceMode`: `sessionStorage` in `shared`. `sessionStorage` is per tabblad en per origin, dus shell en app in **hetzelfde tabblad** delen ze. Daarom openen tegels in `shared` in hetzelfde tabblad (geen `target="_blank"`). Een nieuw tabblad betekent opnieuw aanmelden. |
| Bij afmelden en inactiviteit wordt `sessionStorage` gewist. | Afmelden: §4.4. Inactiviteit: elke pagina (shell en app) start de bestaande `idleTimer` uit `@binnenzak/core` (standaard 15 minuten); navigeren telt als activiteit. Elk tabblad heeft zijn eigen timer (`watchIdle` in `@binnenzak/core`); activiteit en 'Ik werk verder' gelden alleen voor dat tabblad (B-46). Na de timer: `wipeOrigin` mét `sessionStorage` in dat tabblad, zonder bericht op het kanaal. Een ander tabblad wist na zijn eigen inactiviteit. |
| Bij de start wordt `sessionStorage` niet gewist, zodat herladen de aanmelding niet verliest. | Ongewijzigd: de start in `shared` wist IndexedDB, `localStorage` en Cache Storage, niet `sessionStorage`. Dat geldt nu ook voor de navigatie shell → app, die voor de browser een nieuwe start is. |
| Chrome herstelt `sessionStorage` bij "gesloten tabblad heropenen". | Voorstel voor #107 (definitief bij #21): de module houdt in `shared` `binnenzak_laatst_actief` bij. Is dat bij de start ouder dan de inactiviteitstermijn, dan wist de start ook `sessionStorage`. |
| In `shared`: geen IndexedDB- of `localStorage`-cache van inhoud of tokens. | Ongewijzigd. De licentietoken staat in het geheugen; `binnenzak_gebruik`, `binnenzak_thema`, `binnenzak_opslag` en `binnenzak_open` worden in `shared` niet geschreven (§2.2). |
| `shared` wint altijd. | `deviceMode` in de sessie = `shared` als de build **of** een geldige licentie dat zegt (`policyWithLicense`). Wordt het tijdens de sessie `shared`, dan wist de pagina meteen (bestaand gedrag). |
| De service worker cachet in `shared` alleen de app-shell; Cache Storage is na afmelden leeg. | Strenger: in `shared` is er **geen** service worker (§7.4), dus ook geen cache die na het wissen opnieuw gevuld wordt. |

### 4.6 Wat naar de licentie-API gaat

Niets nieuws. Alleen `POST /v1/token` met het SSO-token in `Authorization`, zonder body, zoals `licentietoken.md` §6 en `licentie-api.md`. De origin van de aanvraag blijft `https://app.binnenzak.be` (het pad telt niet voor CORS), dus de CORS-instelling van de API verandert niet. Geen document-ID, geen app-pad, geen titel, geen naam of e-mailadres.

## 5. Tegels

### 5.1 Registry

Eén vaste lijst in de shell (`apps/shell/src/apps.ts`), meegebouwd, nooit opgehaald:

```ts
export interface AppEntry {
  id: string                 // ^[a-z0-9-]{1,32}$, gelijk aan de waarde in de claim `apps`
  naamKey: string            // i18n-sleutel van de naam
  pad: `/${string}/`         // canonieke URL (§1.1)
  kleur: 'voering' | 'app-mint' | 'app-paars' | 'app-amber'   // token uit @binnenzak/ui
  icoon: ComponentType<SVGAttributes<SVGElement>>             // via AppIcon
  beschikbaar: boolean       // false = "binnenkort"
  databases: readonly string[]   // voor wipeOrigin (§2.5), bv. binnenzak-gezinsplan, binnenzak-gezinsplan-sleutels
}
```

| id | Naam | Kleur | Beschikbaar |
|---|---|---|---|
| `gezinsplan` | Gezinsplan | `voering` (koraal) | ja |
| `netwerkkaart` | Werktitel "Netwerkkaart (ecogram)", uit #40 | `app-mint` | nee ("binnenkort") |

- Geen verzonnen productnamen (B-31): de tweede tegel gebruikt de omschrijving uit #40 tot de PO een naam kiest (open vraag 4).
- Een nieuwe kleur alleen met een contrastmeting (WCAG 1.4.11: het icoon ≥ 3:1 tegen de achtergrond, in licht en donker). De naam staat als gewone tekst in de tokens voor tekst, niet op de kleur.

### 5.2 Status per tegel

| Situatie | `beschikbaar` | Status | Weergave |
|---|---|---|---|
| Elk gebruik | `false` | `binnenkort` | Geen link, geen knop, niet focusbaar; tekst "binnenkort" zichtbaar en voor schermlezers. Geen netwerk. |
| Gratis (B-10) | `true` | `actief` | Gewone link naar `pad`. |
| Organisatie, geldige token, `apps` bevat `id` | `true` | `actief` | Link; de licentiestate (`grace`, `readonly`) staat één keer in de kop van de shell, niet per tegel. |
| Organisatie, geldige token, `apps` bevat `id` niet | `true` | `niet-in-abonnement` | Geen link; tekst "Niet in het abonnement van je organisatie". |
| Organisatie, nog nooit een geldige token (B-39) | `true` | `actief` | Link; de app start in alleen-lezen, zoals vandaag. |

- De claim `apps` bestaat al en is verplicht (`licentietoken.md` §2.3). Een token zonder `apps` is ongeldig en wordt geweigerd, dus behandeld als "geen geldige token" (B-39). Er is geen nieuwe claim nodig.
- Wie `/gezinsplan/` rechtstreeks opent met een token zonder `gezinsplan` in `apps`, krijgt de bestaande `readonly` met reden `app-niet-in-licentie`. De tegelstatus is gemak, geen afdwinging (ADR-0005).
- `appStatus` is een pure functie in de sessiemodule, met unit tests (§9).

### 5.3 Recente documenten in de launcher

- De launcher leest per app `createRecentStore({ app, mode }).list()` (B-30). Er is **geen titel**: de shell opent de database van de app niet (§2.1). Een item toont de app-naam en het tijdstip in nl-BE ("Gezinsplan, laatst geopend op 15 december om 14.05 u."). Openen gebeurt via §2.3; de app toont de titel.
- Dat wijkt af van de tekst van #106 ("titel, app, tijdstip"). B-30 is aanvaard en gaat voor; #106 wordt bij de bouw aangepast.
- In `shared` is er geen lijst (B-01, startscherm §6).

## 6. Instellingen

Eén scherm in de shell. Instellingen bevatten geen inhoud en geen persoonsgegevens.

| Instelling | Waarden | Opslag | `shared` |
|---|---|---|---|
| **Gebruik** | Gratis of organisatie (§3.4) | `binnenzak_gebruik` | Alleen tonen, geen keuze bewaard |
| **Standaardopslag** | Gratis: alleen "Op dit toestel" (B-10, geen connectors). Organisatie: de connectors die er zijn (#22, #23), met de cloud als standaard (B-03). | `binnenzak_opslag` | Vast, uitgeschakeld veld met uitleg (B-01) |
| **Thema** | Licht, donker, systeem (standaard) | `binnenzak_thema` | Alleen in het geheugen |
| **Alles wissen op dit toestel** | Bevestiging, dan `wipeOrigin` (§2.5) | n.v.t. | Beschikbaar (en ook automatisch) |

- Gezinsplan leest `binnenzak_thema` en `binnenzak_opslag` via een kleine module zonder netwerk in `@binnenzak/core` (`settings.ts`: lezen, valideren, schrijven, met `mode`). Het huidige thema van Gezinsplan staat alleen in het geheugen (`useTheme.ts`); dat wordt `binnenzak_thema` in `personal`.
- Zolang er geen connector is (#22), heeft "Standaardopslag" maar één waarde en mag het veld als tekst getoond worden in plaats van als keuze.
- Wat wissen **niet** raakt, staat in de tekst: bestanden op de schijf, OneDrive en SharePoint.

## 7. Service worker

**Volgt [ADR-0017](../adr/0017-service-worker-met-eigen-smalle-csp.md) (aanvaard).** Gebouwd in #108.

### 7.1 Waarom een eigen CSP nodig is

Een service worker krijgt de CSP van **zijn eigen** antwoord (`/sw.js`), niet die van de pagina. Een `fetch()` of `cache.addAll()` in de worker valt onder `connect-src`. De huidige `connect-src` bevat bewust geen `'self'` (architectuur §8.1, ADR-0002), dus de worker zou zijn eigen bestanden niet kunnen ophalen. ✅ Bevestigd in Chromium door S0 (§11): met de gewone CSP faalt `cache.addAll(['/'])` met een `TypeError`, met `default-src 'none'; connect-src 'self'` lukt het. ⏳ WebKit: dezelfde test (`apps/shell/e2e/s0-sw-csp.spec.ts`) draait in de CI-job `e2e-webkit` (B-52).

### 7.2 Ontwerp

- **Eén worker**, `/sw.js`, **scope `/`**, geregistreerd door de shell en door elke app (`navigator.serviceWorker.register('/sw.js', { scope: '/' })`). Geen `Service-Worker-Allowed`-header nodig.
- **Handgeschreven**, zonder dependency (geen Workbox): enkele tientallen regels, auditeerbaar.
- **Precache-lijst bij de build**: `scripts/maak-sw.mjs` (na de build) zet in `sw.js` de lijst met eigen bestanden van de shell en alle apps (`/`, `/index.html`, `/gezinsplan/`, `/gezinsplan/index.html`, de gehashte `assets/` en `gezinsplan/assets/`, eigen afbeeldingen en iconen; geen `.map`, niet `sw.js` zelf; het manifest pas met het vervolgissue) en een `buildId`: de SHA-256 van de gesorteerde lijst met de SHA-256 van elk bestand. Zo verandert de cachenaam bij elke inhoudelijke wijziging en blijft de build reproduceerbaar. Cachenaam `binnenzak-shell-<buildId>`.
- **Fetch-handler:**
  - de pagina's (`/`, `/index.html`, `/gezinsplan/`, `/gezinsplan/index.html`): **netwerk eerst**, zonder verbinding de gecachete versie van dat pad. Bij een navigatie telt de querystring niet mee (`/gezinsplan/?sessie=…`). Waarom netwerk eerst: een nieuwe deploy is meteen zichtbaar, en een oude `index.html` uit de cache verwijst nooit naar ontbrekende bestanden;
  - de andere bestanden uit de lijst (gehashte assets, afbeeldingen, iconen): alleen `GET`, alleen **dezelfde origin**, zonder querystring: **cache eerst**, dan netwerk. Hun naam verandert bij elke wijziging, dus de cache kan niet verouderen;
  - **alles anders** (andere origin, `POST`, onbekend pad): de worker roept `respondWith` niet aan. Verzoeken naar `graph.microsoft.com`, `login.microsoftonline.com` en `api.binnenzak.be` passeren dus nooit de cache.
- **Nooit gecachet**, in geen enkele modus: antwoorden van een API, tokens, documenten, iets met een querystring.
- **Updates:** een nieuwe worker installeert in de achtergrond en wordt actief als alle tabbladen dicht zijn (geen `skipWaiting` midden in een sessie). Bij `activate` verwijdert hij oude caches met het voorvoegsel `binnenzak-shell-`. De bestaande melding "herladen" (`updateNeeded`) blijft de manier om een nieuwe versie te vragen.

### 7.3 CSP van `/sw.js`

`default-src 'none'; connect-src 'self'` plus dezelfde andere security-headers. Alleen voor dat ene pad, via een eigen Edge Rule (`bunny.md`). De pagina's houden hun CSP zonder `'self'` in `connect-src`. Ontbreekt de Edge Rule, dan krijgt `/sw.js` de gewone CSP en faalt de worker veilig: geen cache, geen offline, geen verzoek naar buiten.

### 7.4 Wat in `shared`

**Geen service worker.** De pagina registreert hem niet (`registreerWorker` in `@binnenzak/core` registreert alleen in exact `personal`) en `wipeOrigin` (start, afmelden, inactiviteit) heft elke bestaande registratie op (`getRegistrations()` → `unregister()`) en wist Cache Storage. Waarom niet "alleen de app-shell cachen" zoals architectuur §5.4 toelaat: een worker vult na het wissen zijn cache opnieuw, terwijl de e2e-test van ADR-0007 een lege Cache Storage eist. ADR-0007 aanvaardt al dat `shared` niet offline werkt.

## 8. CSP en headers

- **Ongewijzigd** voor elk pad (`/`, `/gezinsplan/`, `/assets/…`, `/gezinsplan/assets/…`): de policy en headers uit `hosting/security-headers.json` (architectuur §8.1). De Edge Rules gelden al voor elk antwoord van de Pull Zone. **Enige uitzondering:** `/sw.js` krijgt de CSP uit het blok `paden` van hetzelfde bestand (§7.3); de andere zes headers blijven gelijk. Het bestand blijft de enige bron.
- **Tweede laag:** elke `index.html` (shell en elke app) krijgt de CSP als meta-tag via `cspMeta`. `npm run headers:build` controleert **elke** `index.html` in `dist/`, niet alleen de root.
- **Geen nieuw extern domein.** De aanmelding (§4.3) gebruikt alleen `login.microsoftonline.com` (al in `connect-src`; een top-level redirect valt niet onder de CSP) en de licentie `api.binnenzak.be`. `form-action 'none'` en COOP `same-origin` blijven, omdat de redirect-flow geen formulier en geen popup gebruikt.
- **Verruimingen alleen via:**
  - **#21**, voor wat aanmelden nodig heeft (bv. `frame-src https://login.microsoftonline.com` voor stil vernieuwen in een iframe, of een COOP-aanpassing voor een popup). Deze spec vraagt dat bewust niet.
  - **ADR-0017**, voor de aparte CSP van `/sw.js` (§7.3).
- **Controle na de deploy** (`controle-live`): de live `index.html` én `gezinsplan/index.html` zijn gelijk aan de build; daarna de headers van `/`, `/index.html`, `/gezinsplan/`, `/gezinsplan/index.html`, een bestand in `/assets/`, een in `/gezinsplan/assets/`, `/gezinsplan/favicon.svg` en `/sw.js` (met de smalle CSP, en precies één CSP-header); en `/gezinsplan/bestaat-niet-<willekeurig>` geeft 404 (B-50). Het manifest komt erbij met het vervolgissue. Upload: eerst alles behalve `sw.js` en de HTML, dan `sw.js`, dan `gezinsplan/index.html`, `index.html` als laatste.
- **Webserverlogs** (`bunny.md` §6): de vaststelling "elke URL is een vast bestand, zonder inhoud" blijft waar (§1.1, §2.3, §4.3 punt 2). Logging blijft uit.

## 9. Testplan

Unit tests (Vitest) en e2e (Playwright, Chromium en WebKit, B-06; WebKit in CI volgens B-52), tegen `vite preview` met `appType: 'mpa'` en de headers uit `hosting/security-headers.json` (ook per pad, `scripts/vite-pad-headers.mjs`). De e2e van de verhuizing draait in `apps/shell/e2e/` tegen de samengevoegde `dist/` (poort 4178).

### 9.1 Verhuizing

| ID | Scenario | Bewijst |
|---|---|---|
| V1 | Maak in `/gezinsplan/` een plan met een herkenbare titel; open `/`; controleer in de pagina op `/` dat `indexedDB.databases()` `binnenzak-gezinsplan` en `binnenzak-gezinsplan-sleutels` bevat; open de tegel; het plan staat er. | Zelfde origin = zelfde opslag (§2.4) |
| V2 | Zet op `/` `localStorage.gezinsplan_document` met een plan van vóór #11; open `/gezinsplan/`; het plan verschijnt en de sleutel is weg. | Oude gegevens op de origin worden op het nieuwe pad gevonden en gemigreerd |
| V3 | Met een passkey (virtuele authenticator): ontgrendelen op `/gezinsplan/` werkt (`rpId` ongewijzigd). | Laag 2 overleeft de verhuizing |
| V4 | Recente verwijzing in de launcher openen → `/gezinsplan/` toont dat plan; `binnenzak_open` is daarna weg; de URL bevat geen UUID. | Overdracht §2.3 |
| V5 | Bewaar met de **oude build** (Gezinsplan met `base: '/'`) op `/` een plan met een herkenbare titel; vervang de server op dezelfde origin door de nieuwe `dist/`; `/gezinsplan/` toont het plan, en `/` toont de launcher met de recente verwijzing zonder kiesscherm (B-48). Chromium en WebKit. | Een bestaand plan overleeft de echte overgang (AC #108) |

### 9.2 Routing

| ID | Scenario |
|---|---|
| R1 | `/` en `/index.html` tonen de launcher; `/gezinsplan/` en `/gezinsplan/index.html` tonen Gezinsplan. |
| R2 | `/bestaat-niet` en `/gezinsplan/bestaat-niet` geven 404, niet de launcher. |
| R3 | Gezinsplan laadt al zijn bestanden onder `/gezinsplan/` (geen verzoek naar `/assets/` of `/images/` van de root). |
| R4 | Geen enkel verzoek tijdens R1–R3 gaat buiten de origin. |
| R5 | Elk voorbeeld uit de tabel van §1.3 (B-51): de URL na het laden is exact de verwachte, en er gaat geen verzoek buiten de origin. |

### 9.3 Kiesscherm en sessie

| ID | Scenario |
|---|---|
| K1 | Eerste start op `/`: kiesscherm met beide keuzes; "Aanmelden" toont "binnenkort" zolang #21 niet klaar is. |
| K2 | "Gratis": nul netwerkverzoeken (alle routes onderschept en geteld), launcher zichtbaar, `binnenzak_gebruik = "gratis"`, na herladen geen kiesscherm. |
| K3 | Build in `shared`: "Gratis" schrijft niets naar `localStorage`; na herladen opnieuw het kiesscherm. |
| K4 | `/gezinsplan/` rechtstreeks zonder keuze: geen kiesscherm, gratis gedrag. |
| K5 (#107) | Met gemockte MSAL en licentie-API (`page.route`): na aanmelden in de shell kent Gezinsplan de state zonder tweede login; de enige aanvraag naar `api.binnenzak.be` heeft geen body en bevat geen titel, naam of e-mailadres. |
| K6 (#107) | `shared` + aangemeld: tokens in `sessionStorage`, niet in `localStorage`; na afmelden en na de inactiviteitstimer (verkorte timer in de test) zijn `sessionStorage`, `localStorage`, IndexedDB en Cache Storage leeg, ook in een tweede open tabblad. |
| K7 (#107) | `binnenzak_terug` met een onbekende waarde of een URL: de shell blijft op `/`. |

### 9.4 Tegels en instellingen

| ID | Scenario |
|---|---|
| T1 | Tegel Gezinsplan is een link naar `/gezinsplan/`; de tegel "binnenkort" is geen link, niet focusbaar, met tekst voor schermlezers. |
| T2 (unit) | `appStatus`: gratis, geldige token met en zonder `gezinsplan` in `apps`, verlopen token (grace, readonly), geen token (B-39). |
| T3 | Toetsenbord en axe zonder fouten op kiesscherm, launcher en instellingen; 360 px en tablet zonder horizontaal scrollen. |
| I1 | Thema en standaardopslag blijven na herladen (`personal`), niet in `shared`. |
| I2 | "Alles wissen" vraagt bevestiging; daarna zijn IndexedDB (ook `binnenzak-gezinsplan`), `localStorage`, `sessionStorage` en Cache Storage leeg, en is er geen service-worker-registratie. |

### 9.5 CSP en headers

| ID | Scenario |
|---|---|
| C1 | Uitbreiding van `e2e/csp.spec.ts`: een `fetch` naar een niet-toegelaten domein wordt geblokkeerd op `/` én op `/gezinsplan/`, ook zonder de CSP-header (meta-tag). |
| C2 | `npm run headers:build` faalt als één `index.html` in `dist/` de meta-tag mist (test met een fixture). |
| C3 | `securityHeaders.test.ts` en `deployWorkflow.test.ts`: de lijst met gecontroleerde paden en de uploadvolgorde van §8. |

### 9.6 Service worker (ADR-0017)

| ID | Scenario |
|---|---|
| S0 | **Vóór de bouw:** een worker met de gewone CSP kan zijn eigen bestanden niet ophalen; met `connect-src 'self'` op `/sw.js` wel (Chromium en WebKit). Bewijst of ADR-0017 nodig is. |
| S1 | `personal`: na een eerste bezoek werken `/` en `/gezinsplan/` offline (`context.setOffline(true)`). |
| S2 | Cache Storage bevat alleen paden uit de precache-lijst: geen antwoord van een andere origin, geen querystring. |
| S3 | Een `fetch` naar een gemockte `api.binnenzak.be` wordt niet door de worker beantwoord en niet gecachet. |
| S4 | `shared`: geen registratie, Cache Storage leeg na de start en na afmelden. |
| S5 | Een nieuwe build (`sw.js` verschilt één byte): na alle tabbladen sluiten is er nog altijd precies één registratie en is de oude cache weg. |
| S6 | Na de oude build en daarna `/` en `/gezinsplan/` geeft `getRegistrations()` precies één registratie, met scope `origin + '/'` en een actieve worker op `/sw.js`. |

### 9.7 Statische controles

| ID | Controle |
|---|---|
| U6 | Lint of privacy guard: `apps/gezinsplan` (en elke app) importeert geen `@azure/msal-browser`, geen `fetchLicenseToken` en roept geen `fetch` aan; alleen `apps/shell/src/session/` mag dat. |
| U7 | De privacy guard (`--dist`) dekt `dist/` inclusief `dist/gezinsplan/` en de shell. |

## 10. Foutgevallen en beveiligingsoverwegingen

### 10.1 Foutgevallen

| Geval | Gedrag |
|---|---|
| `localStorage` geblokkeerd (cookies uit) | Kiesscherm en instellingen werken in het geheugen; geen fout naar de gebruiker behalve de bestaande melding van de app. |
| Ongeldige waarde in een `binnenzak_`-sleutel | Telt als niet gezet (§2.2 regel 2); nooit gelogd. |
| `binnenzak_open` wijst naar een document dat niet meer bestaat | Startscherm met de neutrale melding (startscherm §10), verwijzing weg. |
| Aanmelden mislukt of geannuleerd | Terug naar het kiesscherm; een vaste foutcode, nooit een foutboodschap van MSAL (die kan een e-mailadres bevatten) in de UI of de console. |
| Gebruiker zonder app-rol (#21) | Vaste melding uit i18n; geen naam of tenant in de tekst. |
| Licentie-API onbereikbaar | Gecachete token blijft gelden (`licentietoken.md` §5.4); offline zonder ooit een token: alleen-lezen (B-39). |
| Stil token vernieuwen vraagt interactie in een app | Melding met knop "Opnieuw aanmelden"; in `shared` eerst bewaren (§4.3 punt 6). |
| Twee tabbladen, één meldt af of wist | `BroadcastChannel` `gezinsplan-sessie` (bericht `beeindigd`, alleen in `shared`); het andere tabblad wist en toont het einde van de sessie (bestaand `SessionEnded`). |
| Wissen geblokkeerd door een open tabblad | Bestaande melding van `wipeOrigin` (`blockedTimeoutMs`). |
| Oude `index.html` uit de cache na de deploy | Werkt door: oude assets blijven op Bunny (§1.3). |

### 10.2 Beveiliging en privacy

1. **Geen nieuwe gegevensstroom (ADR-0001, ADR-0002).** De shell voegt geen domein en geen aanvraag toe. De enige netwerkcode (aanmelden en licentie) bestaat al in de plannen van #19 en #21 en verhuist naar één module.
2. **Graph-tokens blijven in de browser.** De sessiemodule geeft een access token alleen aan code in dezelfde origin (de connectors); het gaat nooit naar `api.binnenzak.be`.
3. **MSAL-cache in `personal`** staat in `localStorage` en kan de naam en het e-mailadres uit het ID-token bevatten, onversleuteld. Dat is een spanning met ADR-0004 ("alle lokale opslag"). Beslissen bij #21 (bv. de cache-encryptie van MSAL zelf, of `sessionStorage` ook in `personal`), en in `versleuteling.md` §12 noteren. Deze spec beslist het niet.
4. **Gedeeld toestel en de Entra-sessie:** wissen in de browser wist de sessiecookie van `login.microsoftonline.com` niet. Daarom in `shared`: `prompt: "login"` bij aanmelden en `logoutRedirect` bij afmelden (§4.3, §4.4).
5. **Geen open redirect:** terugkeer na aanmelden alleen naar een pad uit de registry (§4.3 punt 4).
6. **Eén origin, één vertrouwenszone.** Een XSS in de shell of in een app kan aan de opslag van elke app op de origin. Dat was al zo (versleuteling.md §1.2 punt 2) en is de prijs van "één login, één opslag" (architectuur §5.4). De verdediging blijft de CSP, de sanitizer en de privacy guard; daarom krijgt elke nieuwe app dezelfde CI-controles.
7. **Logs en meldingen:** geen titel, document-ID, naam, e-mailadres, tenant-ID of token. Alleen vaste codes (zoals `wipe.ts` en `recent.ts`).
8. **De service worker** cachet geen API-antwoorden, ziet geen andere origins en heeft een smalle eigen CSP (§7).

## 11. Open vragen voor een mens

1. ✅ **ADR-0017:** aanvaard door de PO (2026-12-15, PR #127).
2. ✅ **Aanmelden op een toestel met gratis plannen (B-47):** de shell **blokkeert** het aanmelden tot de plannen als bestand bewaard zijn, of tot de gebruiker bewust "Toch wissen" kiest. Dat geldt als de licentie de modus `shared` oplegt (en alles wist).
3. ✅ **Oude links (B-48):** staat `binnenzak-gezinsplan` al op het toestel, dan slaat de shell het kiesscherm over en neemt "gratis" aan. Aanmelden kan later via de instellingen.
4. ✅ **Tweede tegel (B-49):** "Netwerkkaart (ecogram)", met de status `binnenkort`.
5. **MSAL-cache in `personal`** (§10.2 punt 3): bij #21 te beslissen.

### Resultaat van spike S0 (#108)

`apps/shell/e2e/s0-sw-csp.spec.ts` blijft als regressietest.

| Punt | Chromium (lokaal, Chrome) | WebKit |
|---|---|---|
| 1. Een worker met de gewone CSP faalt op `cache.addAll(['/'])` (`TypeError`); met `default-src 'none'; connect-src 'self'` op `/sw.js` lukt het. | ✅ | ⏳ in CI (`e2e-webkit`, B-52) |
| 2. `vite preview` geeft `/sw.js` precies één CSP, de smalle, via `scripts/vite-pad-headers.mjs`. | ✅ | n.v.t. (server) |
| 3. `vite preview` met `appType: 'mpa'` serveert `/gezinsplan/` als `gezinsplan/index.html`; `/gezinsplan/bestaat-niet` en `/bestaat-niet` geven 404. | ✅ | n.v.t. (server) |
| 4. `launchPersistentContext` behoudt IndexedDB als de server op dezelfde poort stopt en een andere build start. | ✅ | ⏳ in CI |

WebKit staat niet op de ontwikkelomgeving van de agent, en de download is volgens het register alleen in CI toegestaan (B-52). De WebKit-kolom wordt dus pas bewezen door de eerste groene run van `e2e-webkit`.

### Niet geweten

- Hoe Bunny `/gezinsplan/` en `/gezinsplan` bedient (§1.2), en of een Edge Rule per pad kan voor `/sw.js` (§7.3). De checklist in `bunny.md` §2 vraagt dat na te kijken vóór de merge.
- Of de CSP van een service worker in WebKit dezelfde regels volgt als in Chromium (S0, punt 1, in CI).
- De standaard response mode van de MSAL-versie die #21 kiest (§4.3 punt 2).

## 12. Buiten scope

- De bouw van de launcher, het kiesscherm, de instellingen en de sessiemodule (#106, #107); SSO zelf (#21); connectors (#22, #23).
- Wissen per app; `file_handlers` voor `.binnenzak` (B-20); sjablonen (#27).
- Een automatische verhuis van lokale plannen naar de cloud bij aanmelden.
- De publieke website op `binnenzak.be` (ADR-0014).
- Plannen op een andere origin dan `app.binnenzak.be`.
- Google (na de pilot).

# Spec: een `.binnenzak`-bestand openen via de launcher, in de app uit het veld `app`

- **Status:** Ontwerp, wacht op goedkeuring door de PO (bij [#211](https://github.com/TimVanOnckelen/binnenzak/issues/211)). **Hangt af van [ADR-0018](../adr/0018-bestandshandle-kort-doorgeven-van-launcher-naar-app.md) (voorgesteld)**: die wijkt af van ADR-0015 (aanvaard). Zolang ADR-0018 niet aanvaard is, mag alleen §6 (zonder overdracht) gebouwd worden.
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md), [ADR-0004](../adr/0004-versleuteling-toestelsleutel-en-passkey.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [ADR-0015](../adr/0015-bestandshandles-recente-documenten.md), ADR-0018 (voorstel); B-01, B-06, B-13, B-16, B-20, B-30. Specs: [`shell.md`](shell.md) §1.4, §2.2, §2.3, §5.1; [`bestandsformaat.md`](bestandsformaat.md) §2, §7; [`signaleringsplan.md`](signaleringsplan.md) §9 (`andere-app`); [`startscherm.md`](startscherm.md) §1.1 punt 3.
- **Afhankelijk van:** #108 (Gezinsplan op `/gezinsplan/`), #179 (Signaleringsplan op `/signaleringsplan/`, gemerged), het manifest van de suite (vervolgissue van #108, shell.md §1.4), #186 (tegel Signaleringsplan in de registry).

De woorden **moet**, **mag** en **mag niet** zijn normatief.

## 0. Samenvatting

- Het manifest registreert `.binnenzak` (`application/vnd.binnenzak+json`) met **één** handler: `action: "/"`, de launcher (§1).
- De launcher neemt het bestand uit `window.launchQueue`, leest er **alleen het veld `app`** uit (§3) en zoekt de app op in de registry (`APPS`). De bestemming komt altijd uit de registry, nooit uit het bestand.
- In `personal` geeft de launcher de `FileSystemFileHandle` door via de kortlevende database `binnenzak-overdracht` en `sessionStorage.binnenzak_bestand` (§4, ADR-0018), en navigeert in hetzelfde tabblad naar het pad van de app. De app opent het bestand zoals met "Openen", en kan ernaar terugschrijven.
- In `shared` wordt niets bewaard: de launcher zegt bij welke app het bestand hoort, met een knop naar die app (§6).
- Een onbekende of niet-beschikbare app: geen navigatie, melding `andere-app` zonder inhoud (§7).
- Geen netwerk, geen nieuw domein, CSP ongewijzigd (§8).

## 1. Manifest

In `/manifest.webmanifest` (shell.md §1.4), naast de velden uit die paragraaf:

```json
{
  "file_handlers": [
    {
      "action": "/",
      "accept": { "application/vnd.binnenzak+json": [".binnenzak"] },
      "launch_type": "multiple-clients"
    }
  ],
  "launch_handler": { "client_mode": "navigate-new" }
}
```

- **Eén** regel, omdat alle apps dezelfde extensie en hetzelfde MIME-type hebben (B-20). Het besturingssysteem kan niet kiezen op inhoud; de launcher doet dat.
- `action: "/"`: de launcher. Geen querystring, geen fragment (shell.md §1.1: een URL bevat nooit inhoud of een ID).
- `client_mode: "navigate-new"`: elk geopend bestand krijgt een **nieuw** venster. Waarom: met `navigate-existing` zou een open app met niet-bewaarde wijzigingen weggenavigeerd worden. `focus-existing` zou niets routeren.
- `launch_type: "multiple-clients"`: meerdere bestanden tegelijk geven elk een eigen venster, zodat de launcher altijd één bestand krijgt. De launcher weigert toch meer dan één (§7, `meerdere`), voor browsers die dit veld negeren.
- Geen `icons` per handler (dan gebruikt het besturingssysteem het icoon van de app). Geen externe URL.
- Bestaat het manifest nog niet als #211 gebouwd wordt, dan maakt #211 het aan volgens shell.md §1.4. ⏳ De iconen (PNG, eigen bestanden) moeten dan geleverd worden; zonder iconen is de PWA niet installeerbaar en werkt `file_handlers` niet. **Open vraag 3.**

**Waar het werkt:** alleen een **geïnstalleerde** PWA in Chromium op desktop (Chrome, Edge op Windows, macOS, Linux, ChromeOS). Safari, iOS en Firefox kennen `file_handlers` en `launchQueue` niet (B-06); daar verandert niets, de gebruiker opent het bestand in de app met "Openen". Bij de eerste keer vraagt Chromium zelf of de app het bestandstype mag openen; dat is gedrag van de browser, niet van ons.

## 2. Gegevens en opslag

### 2.1 Nieuwe opslag (aanvulling op shell.md §2.2)

| Opslag | Sleutel of database | Waarde | Van | `personal` | `shared` |
|---|---|---|---|---|---|
| IndexedDB | `binnenzak-overdracht`, versie 1, store `bestanden` (keyPath `id`) | Hoogstens enkele records `{ id, v, app, handle, at }` (§2.2), elk hoogstens 60 s geldig | gedeeld (launcher schrijft, app leest en verwijdert) | ja | **nooit geopend** |
| sessionStorage | `binnenzak_bestand` | `{"app":"<app-ID>","key":"<uuid>"}` | gedeeld | ja | nee |

- `binnenzak-overdracht` komt in `ORIGIN_DATABASES` (`packages/core/src/originDatabases.ts`), zodat `wipeOrigin` en "Alles wissen" hem altijd raken, ook zonder `indexedDB.databases()`.
- Waarom een eigen database en niet een store in `binnenzak-recent` (zoals het issue voorstelt): `binnenzak-recent` is verantwoord als lijst **zonder namen** (B-30, startscherm.md §4.3), en een nieuwe store vraagt een versie-upgrade van een database die de launcher en alle apps tegelijk open hebben (`versionchange`). ADR-0018, alternatief F.
- Waarom niet de bestaande sleutel `binnenzak_open`: die betekent "open dit document uit je eigen opslag" (shell.md §2.3) en `takeHandoff` aanvaardt alleen exact `{app,key}`. Een tweede betekenis in dezelfde sleutel maakt de bestaande lezers fout. Een aparte sleutel houdt beide eenvoudig.

### 2.2 Schema van een record

| Veld | Type | Regel |
|---|---|---|
| `id` | string | UUID (`isUuid`), door de launcher gemaakt met `crypto.randomUUID()`. |
| `v` | integer | `1`. Een andere waarde: record ongeldig. |
| `app` | string | Een `id` uit `APPS` met `beschikbaar: true`. |
| `handle` | `FileSystemFileHandle` | Structured clone; `handle.kind === 'file'`. |
| `at` | number | `Date.now()` bij het schrijven. |

**Persoonsgegevens:** `handle.name` (de bestandsnaam) staat leesbaar in de opslag, vaak de naam van een kind of gezin. Dat is de uitzondering van ADR-0018 op ADR-0004. Geen ander veld bevat inhoud of namen.

### 2.3 Levensduur

- `TTL_MS = 60_000`. Een record ouder dan 60 s, of met `at` in de toekomst (meer dan 5 s, klokverschil), is verlopen en wordt verwijderd zonder het te gebruiken.
- **Opruimen (`sweep`)**: bij elke start van de launcher en van elke app met opslag (`STORAGE_APP_IDS`), in `personal`, verwijdert de module alle verlopen records. Een database die niet bestaat, wordt niet aangemaakt: eerst `indexedDB.databases()` als die bestaat; anders openen en, als `onupgradeneeded` vuurt (de database bestond niet), de transactie afbreken en de lege database meteen verwijderen. ⏳ Niet geweten of dat in elke browser spoorloos is; als dat niet lukt, mag de sweep de lege database laten bestaan (ze bevat niets).
- Een geldig record wordt in **één** `readwrite`-transactie gelezen en verwijderd. Wordt het niet gebruikt (verkeerde app, verlopen), dan is het toch weg.

## 3. Het veld `app` lezen (launcher)

Nieuwe pure functie in `@binnenzak/core` (`envelope.ts`):

```ts
/** Leest alleen het veld `app` van een envelop. Gooit FormatError('te-groot' | 'geen-json' | 'geen-envelop'). */
export function peekApp(text: string): string
```

1. `parseJsonText(text)` (bestaand): BOM weg, `te-groot` boven `READ_MAX_BYTES`, `geen-json` als het geen JSON is. De `SyntaxError` wordt nooit doorgegeven (die citeert de invoer).
2. De waarde moet een object zijn (geen array, niet `null`) met **eigen** velden `formatVersion` (integer ≥ 1) en `app` (string, patroon `^[a-z][a-z0-9-]{0,31}$`, bestandsformaat.md §2.1). Anders `geen-envelop`. Gelezen met `Object.hasOwn`, zodat een `__proto__`-sleutel niets doet.
3. Geen andere controle: een hogere `formatVersion`, een versleuteld bestand (`app` staat in de klare envelop, ADR-0012/0016) of een ongeldige payload is het werk van de app, met haar eigen melding (`nieuwere-envelop`, `versleuteld`, `ongeldig`). Zo leest de launcher zo weinig mogelijk.

De launcher leest het bestand zelf met `handle.getFile()`; `file.size > READ_MAX_BYTES` geeft `te-groot` **vóór** het inlezen; daarna `decodeFileBytes` (bestaand). De tekst blijft alleen in een lokale variabele en wordt na `peekApp` niet bewaard.

## 4. Overdracht in `personal` (ADR-0018)

### 4.1 Launcher (`apps/shell/src/launch.ts`)

1. Zo vroeg mogelijk in `main.tsx`, vóór de eerste render: als `'launchQueue' in window`, `launchQueue.setConsumer(consumer)`. Anders niets.
2. `consumer(params)`: `params.files` leeg → niets (gewone start). Meer dan één → `meerdere`. Het element is geen `FileSystemFileHandle` met `kind === 'file'` → `geen-envelop`.
3. Bestand lezen en `peekApp` (§3). Fout → de code (§7).
4. `entry = APPS.find(a => a.id === app && a.beschikbaar)`. Geen `entry` → `andere-app`.
5. Modus: `shared` → §6. `personal` → verder.
6. `putFileHandoff({ app: entry.id, handle })` schrijft het record (§2.2) en `sessionStorage.binnenzak_bestand = {"app":entry.id,"key":id}`. Mislukt één van beide → beide terugdraaien (record verwijderen) en `overdracht-mislukt`.
7. `location.assign(entry.pad)`. De bestemming komt **altijd** uit de registry (geen open redirect, shell.md §10.2 punt 5).
8. Zolang 3 tot 7 loopt, toont de launcher een `role="status"` "Bestand openen…" in plaats van het kiesscherm of de tegels, zodat de gebruiker niet tussendoor iets anders kiest.

De licentie speelt hier geen rol: ook bij `niet-in-abonnement` navigeert de launcher; de app dwingt zelf `readonly` af (shell.md §5.2: de tegelstatus is gemak, geen afdwinging). Het kiesscherm (shell.md §3) wordt overgeslagen: een app werkt ook zonder keuze.

### 4.2 App (Gezinsplan en Signaleringsplan)

1. Bij de start, net als `consumeHandoff` (shell.md §2.3) en vóór het startscherm: `takeFileHandoff(appId, mode)` (één keer per pagina, zoals `createHandoffConsumer`).
   - Leest en **verwijdert** `binnenzak_bestand` vóór de controle; valideert exact `{app,key}`, `app === appId`, `isUuid(key)`, lengte ≤ 128. Anders `null`.
   - In `shared`: altijd `null`, zonder IndexedDB te openen.
   - Leest het record met `id === key` in één `readwrite`-transactie en verwijdert het. Geen record, `v !== 1`, `app !== appId`, verlopen, of `handle?.kind !== 'file'` → `{ fout: 'overdracht-weg' }`.
   - Anders `{ handle }`.
2. Met een handle opent de app het bestand via de bestandsconnector: nieuwe methode `openHandle(handle): Promise<OpenResult>` in `packages/connectors/src/file.ts`. Die doet hetzelfde als `nativeOpen` na de kiezer (`getFile`, `te-groot`, `decodeFileBytes`, `refFor`), zodat de handle daarna **alleen in het geheugen** (de `Map`) zit en "Bewaren als bestand" ernaar kan terugschrijven (`hasHandle` is `true`).
3. Daarna exact hetzelfde pad als **Bestand > Openen**, met dezelfde validatie, foutmeldingen (`andere-app`, `ongeldig`, `versleuteld` met de vraag naar de wachtwoordzin, `nieuwere-payload` alleen-lezen …) en dezelfde bevestigingen als er een plan is dat nog niet als bestand bewaard is (startscherm.md §1.2). Het bestand gaat vóór `binnenzak_open` en vóór "het huidige plan" (startscherm.md §1.1 punt 3).
4. Leesrecht: de handle uit `launchQueue` heeft leesrecht voor de origin. ⏳ **Niet geweten** of dat recht na een structured clone in IndexedDB en een navigatie zonder vraag blijft (`queryPermission({mode:'read'})`). Daarom: is het niet `granted`, dan toont de app een knop "Bestand openen" (`role="alert"` met tekst, knop in de tabvolgorde); de klik roept `requestPermission({mode:'read'})` aan binnen het gebaar en opent daarna. Weigert de gebruiker → `geen-toestemming` (bestaande code van `classifyFileError`), het startscherm. Dit wordt in stap 0 van de bouw nagekeken (open vraag 2).
5. `sweep` (§2.3) bij elke start in `personal`.

## 5. Volgorde in de tijd (voorbeeld)

1. Begeleider dubbelklikt `plan-jonas.binnenzak` (inhoud `{"formatVersion":1,"app":"signaleringsplan",…}`).
2. Chromium opent een nieuw PWA-venster op `/`. De launcher krijgt één handle via `launchQueue`.
3. `peekApp` → `"signaleringsplan"`; registry → `/signaleringsplan/`; modus `personal`.
4. Record `{ id: "9b1d…", v: 1, app: "signaleringsplan", handle, at: 1766053200000 }` in `binnenzak-overdracht`; `sessionStorage.binnenzak_bestand = {"app":"signaleringsplan","key":"9b1d…"}`.
5. `location.assign('/signaleringsplan/')`. De adresbalk toont alleen `/signaleringsplan/`.
6. Het Signaleringsplan leest en wist de sleutel, leest en wist het record, opent het bestand. De opslag bevat geen handle meer.

## 6. Gedrag in de modus `shared` (ADR-0007, B-01), en als ADR-0018 verworpen wordt

- De launcher leest het veld `app` (§3) en zoekt de app op, zoals in `personal`, maar bewaart **niets**: geen IndexedDB, geen `binnenzak_bestand`.
- Bekende app: een melding met de naam **uit i18n van de registry** (nooit uit het bestand), en een knop naar `entry.pad`:
  > Dit bestand hoort bij Signaleringsplan. Op een gedeeld toestel open je het in de app zelf, met Openen.
  > [Naar Signaleringsplan]
- De handle blijft in het geheugen van de launcher tot de pagina verdwijnt.
- Onbekende app: `andere-app` zoals in `personal`.
- **Wordt ADR-0018 verworpen**, dan geldt dit gedrag in **elke** modus, met de tekst `launch.zonderOverdracht` (§7.2). Het acceptatiecriterium "opent in het Signaleringsplan" is dan maar half gehaald (de app opent, het bestand kiest de gebruiker opnieuw); dat staat dan zo in de PR.

## 7. Foutgevallen

### 7.1 Codes

Een fout heeft een code; de melding komt uit i18n; **geen** bestandsnaam, `app`-waarde uit het bestand, inhoud of ID in melding, log of diagnoserapport (ADR-0001, B-16).

| Code | Waar | Wanneer | Gedrag |
|---|---|---|---|
| `meerdere` | launcher | `params.files.length > 1` | Geen navigatie, melding, de launcher daaronder gewoon bruikbaar |
| `te-groot` | launcher | `file.size > READ_MAX_BYTES` | Idem; het bestand wordt niet ingelezen |
| `geen-envelop` | launcher | Geen JSON (`geen-json` telt als `geen-envelop` in de launcher), geen object, geen geldige `formatVersion` of `app`, of geen bestand | Idem |
| `andere-app` | launcher | `app` staat niet in `APPS`, of de app is `beschikbaar: false` (bv. `netwerkkaart`) | Idem. **Het bestand opent nergens** |
| `niet-gelezen` | launcher | `getFile()` of het inlezen faalt (bestand weg, geen recht) | Idem |
| `overdracht-mislukt` | launcher | IndexedDB of sessionStorage faalt (geblokkeerd, vol) | Melding met de knop naar de app (zoals §6) |
| `overdracht-weg` | app | `binnenzak_bestand` gezet, maar record ontbreekt, verlopen, andere app of ongeldig | Startscherm met melding; niets anders verandert |
| (bestaande codes) | app | Alles na het inlezen (`andere-app`, `ongeldig`, `versleuteld`, …) | Zoals Bestand > Openen |

Een ongeldige `binnenzak_bestand`-waarde (geen JSON, extra velden, andere app, geen UUID) is **geen** fout: ze telt als "niet gezet" en wordt verwijderd zonder melding (shell.md §2.2 regel 2).

### 7.2 Teksten (nl-BE)

| Sleutel | Tekst |
|---|---|
| `shell.launch.bezig` | Bestand openen… |
| `shell.launch.meerdere` | Open één bestand tegelijk. |
| `shell.launch.teGroot` | Dit bestand is te groot om te openen. |
| `shell.launch.geenEnvelop` | Dit is geen binnenzak-bestand, of het is beschadigd. |
| `shell.launch.andereApp` | Dit bestand hoort bij een binnenzak-app die je hier niet kunt openen. |
| `shell.launch.nietGelezen` | Het bestand kon niet gelezen worden. Probeer het opnieuw. |
| `shell.launch.overdrachtMislukt` | Het bestand kon niet doorgegeven worden. Open {app} en kies het bestand met Openen. |
| `shell.launch.gedeeld` | Dit bestand hoort bij {app}. Op een gedeeld toestel open je het in de app zelf, met Openen. |
| `shell.launch.zonderOverdracht` | Dit bestand hoort bij {app}. Open de app en kies het bestand met Openen. |
| `shell.launch.naarApp` | Naar {app} |
| `<app>.bestand.overdrachtWeg` | Het bestand kon niet doorgegeven worden. Open het opnieuw. |
| `<app>.bestand.toestemming` | Je browser vraagt of binnenzak dit bestand mag lezen. |
| `<app>.bestand.openen` | Bestand openen |

`{app}` is altijd de naam uit `naamKey` van de registry.

### 7.3 Toegankelijkheid (B-09)

De melding van de launcher is een `role="alert"` boven de tegels, de knop een echte `<a href>` (navigatie) of `<button>`, in de tabvolgorde. Focus naar de melding bij het tonen (`tabIndex=-1`). Teksten via i18n.

## 8. Beveiligings- en privacyoverwegingen

1. **Geen netwerk.** Lezen, routeren en doorgeven gebeuren in de browser. Geen nieuw domein, geen nieuwe aanvraag. De CSP (`hosting/security-headers.json`) blijft **byte-gelijk**: het manifest is `'self'` en valt onder `default-src 'self'` (`manifest-src`). `launchQueue` en IndexedDB vallen niet onder de CSP.
2. **Het bestand is onbetrouwbare invoer.** De launcher toont niets uit het bestand, logt niets, en gebruikt de waarde `app` alleen als sleutel in een vaste lijst. Een waarde als `"../admin"` of `"https://…"` faalt al op het patroon en kan nooit een pad worden. `JSON.parse` voert niets uit; `Object.hasOwn` voorkomt prototypevervuiling.
3. **Geen open redirect.** Navigatie alleen naar `entry.pad` uit `APPS` (zoals shell.md §4.3 punt 4).
4. **sessionStorage en IndexedDB zijn onbetrouwbaar** (elk script op de origin kan ze zetten): de app valideert sleutel en record streng (§4.2) en gebruikt een record één keer. Een geplant record kan alleen een bestand aanbieden dat de gebruiker al aan de origin gaf; daarna geldt de volledige validatie van de app.
5. **De bestandsnaam in de opslag** (ADR-0018): alleen in `personal`, hoogstens 60 s, behalve na een crash tot de volgende start of "Alles wissen". Moet in `versleuteling.md` §3.5 en §12 en in de DPIA (#32). De cookieverklaring (`InfoDialog` in elke app en in de shell) noemt `binnenzak-overdracht` en `binnenzak_bestand`.
6. **Modus `shared`:** de database wordt nooit geopend (openen maakt hem al aan). Getest met een gespiede `indexedDB.open` (§9).
7. **Geen dataverlies door navigatie:** `navigate-new` laat open vensters met niet-bewaarde wijzigingen met rust.
8. **Versleutelde bestanden:** de launcher ontsleutelt niets en vraagt geen wachtwoordzin; `app` staat in de klare envelop.
9. **Diagnoserapport:** alleen de codes van §7.1 (allowlist in `packages/core/src/diagnose.ts` uitbreiden met `overdracht-weg`), nooit een naam of `app`-waarde uit het bestand.
10. **Geen eigen cryptografie**: deze spec voegt geen versleuteling toe.

## 9. Testgevallen

### 9.1 Kern (Vitest)

| ID | Test |
|---|---|
| P1 | `peekApp` geeft `gezinsplan` en `signaleringsplan` voor de bestaande fixtures (`geldig/`, ook versleuteld en met BOM). |
| P2 | `peekApp` geeft `geen-envelop` voor: array, `null`, getal, object zonder `app`, `app` als getal, `app: "Signaleringsplan"`, `app: "../x"`, `app` van 33 tekens, `formatVersion` 0 of `"1"`, `app` alleen via `__proto__`. `geen-json` voor geen JSON. `te-groot` boven `READ_MAX_BYTES`. |
| P3 | `peekApp` met `formatVersion: 2` of een ongeldige payload geeft toch de `app` (de app beslist). |
| P4 | Bij elke fout van P2: de `message` van de fout en elk gespied `console`-bericht bevatten geen markeertekst uit het bestand (`app: "MARKEER-…"` met een ongeldig patroon). |
| H1 | `putFileHandoff` + `takeFileHandoff` (fake-indexeddb, een nep-handle `{ kind: 'file', name: 'MARKEER' }`): de app krijgt dezelfde handle; daarna zijn record en sleutel weg; een tweede `take` geeft `null`. |
| H2 | Verlopen (`at` 61 s oud, of 10 s in de toekomst), `v: 2`, andere app, `kind: 'directory'`: `overdracht-weg`, record weg. |
| H3 | Ongeldige `binnenzak_bestand`: geen JSON, extra veld, geen UUID, te lang, andere app → `null`, sleutel weg, geen melding. |
| H4 | `shared`: `put` en `take` openen IndexedDB nooit (gespiede `indexedDB.open`), schrijven geen sessionStorage. |
| H5 | `sweep` verwijdert alleen verlopen records en laat een vers record van een ander tabblad staan. |
| H6 | `ORIGIN_DATABASES` bevat `binnenzak-overdracht`; `wipeOrigin` wist hem (bestaande wistest uitgebreid). |
| H7 | Fouten van de module dragen een vaste boodschap; logs alleen een vaste bewerking en `safeErrorName` (zoals `recent.ts`). |

### 9.2 Bestandsconnector (Vitest)

| ID | Test |
|---|---|
| C1 | `openHandle(handle)` geeft `{ ref, text }`; `hasHandle(ref)` is `true`; `save` met die `ref` en `ifMatch` schrijft naar dezelfde handle. |
| C2 | `openHandle` met een bestand boven `READ_MAX_BYTES` geeft `te-groot` zonder `arrayBuffer` aan te roepen. |
| C3 | `NotAllowedError` van `getFile` → `PermissionError` (code `geen-toestemming`). |

### 9.3 Launcher (Vitest, jsdom, gemockte `launchQueue`)

| ID | Test |
|---|---|
| L1 | Signaleringsplan-bestand, `personal`: record en sleutel geschreven, `location.assign('/signaleringsplan/')`. Gezinsplan-bestand: `'/gezinsplan/'`. |
| L2 | `app: "onbekend"` en `app: "netwerkkaart"` (`beschikbaar: false`): `andere-app`-melding, geen `assign`, geen record, geen sleutel. De DOM bevat de markeertekst uit het bestand niet. |
| L3 | Twee bestanden: `meerdere`, niets gelezen (`getFile` niet aangeroepen). |
| L4 | Geen `launchQueue` in `window`: geen fout, gewone launcher. Lege `files`: gewone launcher. |
| L5 | `shared`: melding `gedeeld` met de naam uit i18n en een link naar het pad; `indexedDB.open` nooit aangeroepen; geen sessionStorage. |
| L6 | IndexedDB faalt bij `put`: `overdracht-mislukt`, geen half record, geen sleutel, geen `assign`. |
| L7 | Geen `fetch`, geen `XMLHttpRequest`, geen `sendBeacon` tijdens de hele flow (gespied, zoals `geenNetwerk.test.ts`). |
| L8 | Manifest (statische test): exact één `file_handlers`-regel met `action: "/"`, het MIME-type en `.binnenzak`; `launch_handler.client_mode` is `navigate-new`; geen URL buiten de origin in het manifest. |
| L9 | De CSP in `hosting/security-headers.json` is gelijk aan de vastgelegde waarde van vóór #211 (bestaande headertest; geen wijziging toegelaten). |

### 9.4 Apps (Vitest)

| ID | Test |
|---|---|
| A1 | Gezinsplan en Signaleringsplan: met een geldige overdracht opent het plan bij de start (vóór `binnenzak_open` en vóór meta `current`), met `hasHandle` waar. |
| A2 | `overdracht-weg`: startscherm met de melding; meta `current` ongewijzigd. |
| A3 | Een Gezinsplan-bestand doorgegeven aan het Signaleringsplan (geplant record): bestaande `andere-app`-melding van de app, niets bewaard. |
| A4 | Leesrecht `prompt`: knop "Bestand openen"; klik roept `requestPermission` aan; weigeren → `geen-toestemming`. |
| A5 | De diagnose bevat bij elke code van §7.1 geen markeertekst (bestaande diagnosetest uitgebreid). |

### 9.5 End-to-end (Playwright, Chromium)

Het besturingssysteem kan in CI geen bestand aan een geïnstalleerde PWA geven. De e2e-test zet daarom vóór het laden een `window.launchQueue` met `addInitScript`, die `setConsumer` meteen aanroept met een **echte** `FileSystemFileHandle` uit het Origin Private File System (`navigator.storage.getDirectory()`), gevuld met een fixture. Een echte handle is nodig, omdat IndexedDB alleen een echte handle kan klonen. Het OPFS wordt na de test gewist.

| ID | Test |
|---|---|
| E1 | Fixture `signaleringsplan/geldig/…` → de launcher navigeert naar `/signaleringsplan/` en het plan is zichtbaar (titel uit de fixture); de URL bevat geen ID en geen querystring; `binnenzak-overdracht` is leeg; `binnenzak_bestand` bestaat niet. |
| E2 | Fixture `gezinsplan/geldig/…` → zelfde in `/gezinsplan/`. |
| E3 | Fixture met `app: "onbekend"` → de URL blijft `/`, de melding `andere-app` staat er, de pagina bevat geen markeertekst uit het bestand; geen record. |
| E4 | Build in `shared` (bestaande tweede e2e-build): melding met knop; `indexedDB.databases()` bevat geen `binnenzak-overdracht`. |
| E5 | In E1–E4: geen enkel verzoek naar een andere origin (`page.on('request')`). |
| E6 | Na E1: "Bewaren als bestand" schrijft terug naar dezelfde OPFS-handle (geen kiezer). |

**Handmatig, vóór de release** (Chrome op Windows, door de PO of een tester): PWA installeren, een `.binnenzak` van elke app dubbelklikken, een onbekende app dubbelklikken, en twee bestanden tegelijk openen. Resultaat in de PR.

## 10. Bewust buiten scope

- Bestanden openen in Safari, iOS en Firefox (geen API).
- `kind: 'file'` in recente documenten en het bewaren van handles na het openen (ADR-0015 blijft).
- Een bestand dat in de app zelf binnenkomt (bv. met `launchQueue` op `/signaleringsplan/`): de enige `action` is `/`.
- Andere bestandstypes (`.gpl`, `.docx`) via `file_handlers`.
- `share_target`, slepen naar de launcher, `protocol_handlers`.
- Iconen en installatieknop van de PWA (manifest-vervolgissue van #108), behalve als #211 het manifest moet aanmaken (open vraag 3).

## 11. Open vragen voor een mens

1. **ADR-0018** aanvaarden, verwerpen (dan §6 in elke modus), of alternatief A (tweede venster met `postMessage`) kiezen?
2. ⏳ **Niet geweten:** blijft het leesrecht van een handle uit `launchQueue` na een structured clone en een navigatie, zonder nieuwe vraag? De bouw controleert dit eerst met een kleine spike in Chrome (stap 0); de knop van §4.2 punt 4 vangt het geval "nee" op.
3. **Manifest en iconen:** bestaat het manifest (vervolgissue van #108) nog niet, mag #211 het dan aanmaken, en wie levert de iconen?
4. ⏳ **Niet geweten:** respecteren alle Chromium-versies `launch_type: "multiple-clients"` en `launch_handler` bij bestanden? De launcher weigert meer dan één bestand toch (`meerdere`).
5. ⏳ **Niet geweten:** welk `Content-Type` Bunny geeft voor `.webmanifest` en of daar een Edge Rule voor nodig is (bunny.md §1, `controle-live`).

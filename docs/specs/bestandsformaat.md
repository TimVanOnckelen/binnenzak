# Spec: het bestandsformaat `.binnenzak`

- **Status:** Ontwerp, bij [#10](https://github.com/TimVanOnckelen/binnenzak/issues/10)
- **Licentie:** deze spec en de JSON Schema's in `packages/core/schema/` vallen onder **CC BY 4.0**, de voorbeeldcode onder MIT, los van de FSL-licentie van de code (ADR-0003 punt 8, B-21).
- **Bron van de beslissingen:** [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md), B-18 t.e.m. B-22, [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md). Bij twijfel wint de ADR.

De woorden **moet**, **mag** en **mag niet** zijn normatief. Een "lezer" is elke software die een `.binnenzak`-bestand opent, een "schrijver" elke software die er een maakt of bewaart.

## 1. Overzicht

Een `.binnenzak`-bestand is **één JSON-document in UTF-8** (zonder ZIP, B-19), met een gemeenschappelijke **envelop** rond een app-specifieke **payload**.

| Eigenschap | Waarde |
|---|---|
| Extensie | `.binnenzak`, voor alle apps (B-20) |
| MIME-type | `application/vnd.binnenzak+json` |
| Codering | UTF-8. Een lezer moet een BOM negeren. Een schrijver mag geen BOM schrijven. |
| Opmaak | `JSON.stringify(envelop, null, 2)`, gevolgd door één `\n`. Leesbaar en diffbaar (ADR-0003). |
| Welke app opent het? | Het veld `app`, niet de bestandsnaam. |

De payload van elke app staat in haar eigen spec, onder dezelfde licentie (CC BY 4.0): Gezinsplan in §3 hieronder, Signaleringsplan (`app: "signaleringsplan"`) in [`signaleringsplan.md`](signaleringsplan.md) §2 en §3 ([#175](https://github.com/TimVanOnckelen/binnenzak/issues/175), B-67).

## 2. De envelop (`formatVersion` 1)

```jsonc
{
  "formatVersion": 1,
  "app": "gezinsplan",
  "schemaVersion": 4,
  "kind": "document",
  "id": "3f0c6a8e-6d1b-4b7e-9a51-2b9a0f4c1d22",
  "createdAt": "2026-12-14T10:00:00.000Z",
  "updatedAt": "2026-12-14T11:30:00.000Z",
  "lock": null,
  "history": [],
  "comments": [],
  "encryption": null,
  "payload": { }
}
```

### 2.1 Velden

| Veld | Type | Verplicht | Regels |
|---|---|---|---|
| `formatVersion` | integer | ja | `1` voor deze spec. Versie van de envelop, niet van de payload. |
| `app` | string | ja | Patroon `^[a-z][a-z0-9-]{0,31}$`. Bekend: `gezinsplan` (§3) en `signaleringsplan` ([`signaleringsplan.md`](signaleringsplan.md) §3). |
| `schemaVersion` | integer | ja | ≥ 1. Versie van de payload van die app (§4). |
| `kind` | string | ja | `"document"` of `"template"` (B-18, §2.4). |
| `id` | string | ja | UUID (RFC 9562), kleine letters, patroon `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`. Stabiel over alle versies van hetzelfde document. |
| `createdAt`, `updatedAt` | string | ja | ISO-8601 in UTC met `Z`, patroon `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$`. |
| `lock` | object of `null` | nee (standaard `null`) | `{ by, at, expiresAt }`. Invulling in [#23](https://github.com/TimVanOnckelen/binnenzak/issues/23). |
| `history` | array | nee (standaard `[]`) | Items `{ by, at, summary }`, **maximaal 200** (§2.3). Invulling in [#24](https://github.com/TimVanOnckelen/binnenzak/issues/24). |
| `comments` | array | nee (standaard `[]`) | Items `{ id, nodeId, by, at, text, resolved }`. Invulling in #24. |
| `encryption` | object of `null` | nee (standaard `null`) | `{ alg, kdf, params, iv, keyRef }`. Invulling in [#12](https://github.com/TimVanOnckelen/binnenzak/issues/12). |
| `payload` | object, of string als `encryption` niet `null` is | ja | App-specifiek (§3), of base64-ciphertext. |

Een schrijver **moet** alle velden schrijven, ook de optionele (met hun standaardwaarde). Een lezer **moet** ontbrekende optionele velden aanvullen met hun standaardwaarde.

Subobjecten:

| Object | Velden |
|---|---|
| `lock` | `by`: string of `null` · `at`: datum · `expiresAt`: datum |
| history-regel | `by`: string of `null` · `at`: datum · `summary`: string, max. 500 tekens |
| comment | `id`: UUID · `nodeId`: UUID van een onderdeel in de payload · `by`: string of `null` · `at`: datum · `text`: string · `resolved`: boolean · `statusAt`: datum, optioneel (tijdstip van de laatste statuswijziging; bij samenvoegen wint de recentste, #93) · `deleted`: `true`, optioneel (grafsteen van een verwijderde opmerking: `text` is dan leeg, `by` is `null`, `at` en `statusAt` zijn het tijdstip van verwijderen; bij samenvoegen wint de grafsteen altijd, zodat de tekst niet terugkomt uit een oudere kopie die samengevoegd wordt; een oudere kopie die geopend wordt zonder samenvoegen, bevat de tekst nog wel, #93) |
| `encryption` | `alg`: string · `kdf`: string of `null` · `params`: object · `iv`: string (base64) · `keyRef`: string of `null` |

`by` is de weergavenaam uit het M365- of Google-account. In de gratis versie zonder account is `by` `null`. Het issue noemde `path` en `salt`; deze spec volgt ADR-0003 (`nodeId`, `params`). Een eventuele salt hoort in `params`.

### 2.2 Vooruit compatibel (ADR-0003 punt 5)

- Elk object in de envelop en in de payload mag **onbekende velden** bevatten. Het schema zet daarom nergens `additionalProperties: false`.
- Een schrijver **moet** onbekende velden die hij bij het lezen kreeg, ongewijzigd terugschrijven: op het niveau van de envelop, de payload en elk onderdeel (aspect, detail, sectie, persoon).
- Een lezer **mag** onbekende velden niet weergeven of interpreteren. Ze worden ook nooit gelogd.
- De volgorde van de bekende velden is die van §2. Onbekende velden komen erna, in de volgorde waarin ze gelezen werden.

### 2.3 Begrensde geschiedenis (ADR-0003 punt 7)

Als een nieuwe regel `history` boven 200 regels zou brengen, voegt de schrijver de oudste regels samen tot één regel:

```json
{ "by": null, "at": "<at van de oudste samengevoegde regel>", "summary": "<n> oudere wijzigingen samengevat" }
```

Daarna telt `history` precies 200 regels. Een samenvatting bevat nooit inhoud uit de payload. Een lezer die een bestand met meer dan 200 regels krijgt, opent het toch (geen gegevensverlies) en begrenst bij het volgende bewaren.

### 2.4 Sjablonen (B-18)

Een bestand met `kind: "template"` wordt niet als zichzelf bewerkt. Bij openen maakt de app er een nieuw document van: een nieuwe `id`, `kind: "document"`, `createdAt` en `updatedAt` op nu, en `lock: null`, `history: []`, `comments: []`. De payload en onbekende velden blijven. Sjablonen beheren hoort bij [#27](https://github.com/TimVanOnckelen/binnenzak/issues/27). Signaleringsplan wijkt hiervan af: daar krijgen alle payload-id's een nieuwe waarde, worden de persoonsvelden leeg en gaan onbekende velden niet mee ([`signaleringsplan.md`](signaleringsplan.md) §3.8 S2).

## 3. De payload van Gezinsplan

### 3.1 `schemaVersion` 4 (huidig)

Sinds [#158](https://github.com/TimVanOnckelen/binnenzak/issues/158) (B-56). Het enige verschil met versie 3: het optionele veld **`view`**, de gekozen weergave van het plan ([`weergaven.md`](weergaven.md) §7 en §10). Sinds versie 3 ([#130](https://github.com/TimVanOnckelen/binnenzak/issues/130)) zijn `x` en `y` de **positie van de kaart** op het werkvlak. Het positiemodel (oorsprong, eenheid, normalisatie, samenvoegen) staat in [`mindmap-bewerken.md`](mindmap-bewerken.md) §2 tot §5.

```jsonc
{
  "familyMember": { "id": "uuid", "name": "Sam", "photo": "data:image/png;base64,..." },
  "aspects": [
    {
      "id": "uuid", "title": "School / Werk", "color": "#FF6B6B",
      "x": 420, "y": -180, "width": 320, "height": 240,
      "details": [
        { "id": "uuid", "content": "<p>...</p>", "startNewRow": true,
          "sections": [ { "id": "uuid", "title": "CAW", "content": "<p>...</p>" } ] }
      ],
      "subAspects": [ /* zelfde vorm als een aspect */ ]
    }
  ],
  "view": "tabel"
}
```

| Pad | Type | Verplicht | Regels |
|---|---|---|---|
| `familyMember.id` | UUID | ja | |
| `familyMember.name` | string | ja | Mag leeg zijn. |
| `familyMember.photo` | string | nee | Alleen `data:image/(png\|jpeg\|gif\|webp);base64,...`. Geen URL, geen SVG. |
| `aspects[]` | array | ja | |
| `aspect.id` | UUID | ja | Uniek in het hele bestand. |
| `aspect.title` | string | ja | |
| `aspect.color` | string | ja | `^#[0-9a-fA-F]{6}$` |
| `aspect.x`, `.y` | integer | nee | Positie van de linkerbovenhoek van de kaart in werkvlak-eenheden, `-5000 ≤ x, y ≤ 5000`. **Samen of allebei weg** (`dependentRequired`). Bij een onderdeel relatief tegenover het midden van de naamkaart, bij een subonderdeel tegenover de linkerbovenhoek van zijn onderdeel. Geen positie: de app schikt de kaart automatisch. Een lezer normaliseert vóór de schemacontrole (`mindmap-bewerken.md` §2.3): een rare positie valt weg of wordt geklemd, het bestand opent wel. |
| `aspect.width`, `.height` | number | nee | Eindig getal. Bewaard, niet gebruikt. |
| `aspect.details[]` | array van detail | ja | |
| `aspect.subAspects[]` | array van aspect | nee | De app toont één niveau. Diepere niveaus blijven bewaard, maar worden niet getoond. |
| `detail.id` | UUID | ja | Uniek in het hele bestand. |
| `detail.content` | string (HTML) | ja | Subset van de sanitizer (`src/sanitize.ts`). Afbeeldingen alleen als data-URL. |
| `detail.startNewRow` | boolean | nee | Standaard `true`. |
| `detail.sections[]` | array | nee | `{ id: UUID, title: string, content: HTML }` |
| `view` | string | nee | De gekozen weergave: exact één van `mindmap`, `boom`, `tabel`, `kaarten`, `levenswiel` (`enum`). Ontbreekt het, dan geldt `mindmap`. De app schrijft het veld pas als iemand een weergave kiest. Een lezer laat elke andere waarde (onbekend, `null`, een getal, hoofdletters) weg vóór de schemacontrole, zonder log of melding: het bestand opent wel en toont de mindmap. Een waarde die de app kent maar nog niet kan tonen, toont de mindmap en blijft in het bestand. **Samenvoegen** (ADR-0006, #23): `view` is een scalair, de recentste keuze wint, nooit een conflictvraag. In een versleuteld bestand zit het veld in de ciphertext, zoals de hele payload. |

Ten opzichte van het oude `FamilyPlan` staan `id`, `createdAt` en `updatedAt` **niet** in de payload: die horen in de envelop. Elke `id` is een UUID en uniek in het bestand (ADR-0003 punt 3).

Het JSON Schema kan niet controleren of HTML veilig is. **Een geldig bestand is niet per se een veilig bestand** (§6).

### 3.1.1 `schemaVersion` 3 (vorige versie)

Zoals versie 4, zonder het veld `view`. Een v3-bestand opent zonder verlies: migratie 3 → 4 is de identiteit (§4). Het schema van versie 3 blijft ongewijzigd.

### 3.2 `schemaVersion` 2 (oud)

Zoals versie 3, met één verschil: `aspect.x`, `.y` zijn optionele **eindige getallen zonder betekenis**. De vroegere app (vóór commit `4206b7a`) schreef er het midden van de kaart in het stelsel van de oude SVG-mindmap in; de import uit `localStorage`, `.gpl` en DSL bewaarde die waarden. Daarom wist migratie 2 → 3 ze (§4). Het schema van versie 2 blijft ongewijzigd.

### 3.3 `schemaVersion` 1 (oud)

Versie 1 is het oude `FamilyPlan` zoals de app het tot nu bewaarde in `localStorage` en in `.gpl`, verpakt in een envelop. Het schema voor versie 1 is bewust soepel:

- `details[]` mag strings bevatten in plaats van objecten;
- een `id` mag ontbreken, leeg zijn, geen UUID zijn (`member-1`, `detail-1`) of dubbel voorkomen;
- `id`, `createdAt` en `updatedAt` mogen in de payload staan;
- `color` mag ongeldig zijn.

Er bestaan geen `.binnenzak`-bestanden met versie 1 in het wild. Versie 1 bestaat zodat de import (§5) via dezelfde migratie loopt als elk ander oud bestand.

## 4. Migraties (ADR-0003 punt 4)

- Elke app levert `migrate(fromVersion: number, payload: unknown): unknown`. Die brengt de payload stap voor stap (`1 → 2 → ...`) naar de huidige `schemaVersion`. Migraties zijn **puur**: geen DOM, geen netwerk, geen opslag. Nieuwe ID's komen uit `crypto.randomUUID()`, injecteerbaar voor tests.
- Na een migratie moet de payload geldig zijn volgens het schema van de huidige versie.
- Een migratie behoudt onbekende velden.
- **Migratie 1 → 2 (Gezinsplan):**
  1. Zet `payload.id`, `payload.createdAt` en `payload.updatedAt` over naar de envelop als die daar nog niet geldig staan, en verwijder ze uit de payload.
  2. Vervang elke string in `details[]` door `{ id, content }`.
  3. Geef elk onderdeel zonder geldige of met een dubbele UUID een nieuwe UUID (persoon, aspect, subaspect, detail, sectie).
  4. Vervang een ongeldige `color` door de eerste kleur uit `COLORS`.
  5. Zet `familyMember` op `{ id, name: "" }` als het ontbreekt.
- **Migratie 2 → 3 (Gezinsplan, #130):**
  1. Verwijder `x` en `y` van elk aspect, op elk niveau (`aspects[]`, `subAspects[]` en dieper).
  2. Laat al het andere ongewijzigd: `width`, `height`, onbekende velden, de volgorde van velden en arrays. Geen nieuwe id's.
  3. Een v1-bestand of een import loopt via `1 → 2 → 3` en verliest zo ook zijn oude `x`/`y`.
  4. Gevolg: een bestaand `.binnenzak`-bestand opent eenmalig als gemigreerd en wordt niet gekoppeld om te overschrijven (`mindmap-bewerken.md` §3.4).
- **Migratie 3 → 4 (Gezinsplan, #158, B-56):**
  1. De identiteit: de payload blijft exact gelijk, alleen `schemaVersion` wordt 4. Geen v3-schrijver zette `view`; ontbreekt het, dan geldt de mindmap.
  2. Een payload die geen object is, geeft `ongeldig`, zoals bij de vorige stappen.
  3. Waarom een nieuwe versie voor een optioneel veld: `view` heeft een vaste lijst waarden. Een oudere app opent een v4-plan alleen-lezen in plaats van een keuze stil te negeren, en een volgende weergave krijgt zo ook een nieuwe versie.
  4. Gevolg, zoals bij 2 → 3: een v3-bestand opent eenmalig als gemigreerd en wordt niet gekoppeld om te overschrijven, zodat een app die alleen versie 3 kent het bestand blijft kunnen wijzigen tot iemand het bewust als v4 bewaart.
- **Hogere `schemaVersion` dan de app kent:** de app opent het bestand **alleen-lezen**, zonder te migreren, met een melding. Ze schrijft het niet terug, ook niet via autosave.
- **Hogere `formatVersion` dan de lezer kent:** de lezer weigert het bestand met een duidelijke melding (§7). De envelop zelf is dan onbekend, dus alleen-lezen openen kan niet veilig.
- Elke `schemaVersion` krijgt fixtures en tests, voor altijd (ADR-0003, Gevolgen).

## 5. Import van oude Gezinsplan-gegevens

Alle drie de bronnen lopen via één pad: oud `FamilyPlan` → envelop met `schemaVersion: 1` → `migrate()` → normaliseren en saniteren.

| Bron | Herkenning | Werkwijze |
|---|---|---|
| `localStorage`, sleutel `gezinsplan_autosave` | Bestaat bij de eerste start van de nieuwe versie | Eenmalig, automatisch (§5.1). |
| `.gpl`-bestand | Inhoud begint (na witruimte) niet met `{` | base64 → UTF-8 → JSON (`parseGpl`), dan het gemeenschappelijke pad. |
| DSL-tekst | Geen automatische herkenning | `dslToPlan()`, dan het gemeenschappelijke pad. Alleen een functie, zonder knop in de UI (B-17). |

De envelop krijgt bij import: `app: "gezinsplan"`, `kind: "document"`, `id` uit het oude plan als dat een UUID is (anders een nieuwe), en `createdAt`/`updatedAt` uit het oude plan als die geldig zijn (anders nu).

### 5.1 Eenmalige migratie van `localStorage`

Nieuwe sleutel: **`gezinsplan_document`**, met de envelop als JSON. De oude sleutel wordt niet hergebruikt, zodat een teruggerolde oudere versie de envelop niet als oud plan leest en overschrijft.

Bij de start van de app:

1. Bestaat `gezinsplan_document`, gebruik die. Klaar.
2. Bestaat alleen `gezinsplan_autosave`: lees en converteer de inhoud in het geheugen.
3. Verwijder `gezinsplan_autosave` en schrijf daarna `gezinsplan_document`. In die volgorde, omdat beide samen de quota van ±5 miljoen tekens kunnen overschrijden.
4. Mislukt het schrijven, zet dan de oorspronkelijke string terug onder `gezinsplan_autosave` en ga verder met het plan in het geheugen. Bij de volgende start probeert de app opnieuw. Er gaat nooit iets verloren.
5. Is de oude inhoud onleesbaar (geen JSON), laat ze dan staan, start met een leeg plan en log alleen het fouttype.

De migratie is idempotent: een tweede start doet niets meer. `STORAGE_KEYS` en de tabel in het infovenster vermelden `gezinsplan_document` in plaats van `gezinsplan_autosave`. "Alles wissen" wist beide sleutels.

> **Sinds #11** migreert de app van `localStorage` naar IndexedDB (database `binnenzak-gezinsplan`), met dezelfde regel dat er niets verloren gaat. Zie `apps/gezinsplan/src/format/storageMigration.ts` en `usePlanStore`.

## 6. Afbeeldingen en grootte (ADR-0003 punt 6)

- Afbeeldingen zijn **altijd ingebed** als data-URL (png, jpeg, gif of webp), verkleind tot maximaal 1600 px aan de langste zijde. Een externe URL, een `blob:`-URL of SVG mag niet. Een schrijver normaliseert vóór het schrijven, dus een externe afbeelding kan nooit in een bestand belanden (#4, #51).
- Grootte = aantal UTF-8-bytes van het hele bestand zoals de schrijver het schrijft. 1 MB = 1 000 000 bytes.

| Grootte | Gedrag |
|---|---|
| < 5 MB | Normaal. |
| 5 MB tot 10 MB | Waarschuwing. |
| > 10 MB | Geen afbeeldingen meer toevoegen. Een bestaand bestand opent en bewaart wel, met een waarschuwing (weigeren is gegevensverlies, zoals `src/planSize.ts` al doet). |
| > 30 MB | De lezer weigert het bestand (`te-groot`). Zo'n bestand komt niet uit onze schrijver en kan de tab laten vastlopen. Bevestigd door de PO (B-35). |

## 7. Foutgevallen

Een lezer geeft een fout met een **code**. De melding in de UI komt uit een vaste tekst per code. Een fout, log of diagnoserapport bevat **nooit** inhoud, namen, veldwaarden of JSON-paden met onbekende sleutels (ADR-0001, B-16).

| Code | Wanneer | Gedrag | Melding (nl-BE) |
|---|---|---|---|
| `te-groot` | > 30 MB | Weigeren | Dit bestand is te groot om te openen. |
| `geen-json` | Geen geldige JSON of UTF-8 | Weigeren | Dit bestand kon niet geopend worden. Is het een `.binnenzak`- of `.gpl`-bestand? |
| `geen-envelop` | JSON zonder geldige `formatVersion`, of geen object | Weigeren (behalve het `.gpl`-importpad) | idem |
| `nieuwere-envelop` | `formatVersion` > 1 | Weigeren | Dit bestand is gemaakt met een nieuwere versie van binnenzak. Werk de app bij en probeer opnieuw. |
| `andere-app` | `app` ≠ `gezinsplan` | Weigeren | Dit bestand hoort bij een andere binnenzak-app. |
| `versleuteld` | `encryption` ≠ `null` | Interne code: eerst ontsleutelen met de zin ([`versleuteling.md`](versleuteling.md) §5.5 en §6) | Dit bestand is versleuteld. Open het via Openen, dan vraagt Gezinsplan de wachtwoordzin. |
| `ongeldig` | Envelop of payload valideert niet, ook niet na migratie | Weigeren | Dit bestand is beschadigd of onvolledig en kon niet geopend worden. |
| `nieuwere-payload` | `schemaVersion` > huidig | **Alleen-lezen openen** | Dit plan is gemaakt met een nieuwere versie van Gezinsplan. Je kunt het bekijken en exporteren, maar niet wijzigen. |
| `groot` | 5 MB tot 30 MB | Openen, waarschuwen | Bestaande teksten over de grootte. |
| `afbeeldingen-verwijderd` | Sanitizer verwijderde afbeeldingen | Openen, waarschuwen | Bestaande tekst (#4). |

## 8. Beveiligingsoverwegingen

1. **Elk bestand is onbetrouwbare invoer.** Ook een geldig bestand met de huidige versie gaat na `migrate()` altijd door `normalizePlanReport()` (sanitizer, kleurcontrole, data-URL-controle). Het schema is een structuurcontrole, geen beveiliging.
2. **Geen `eval` in de app.** Ajv compileert schema's met `new Function` en dat botst met de CSP (geen `unsafe-eval`). Ajv draait daarom alleen in de tests. De runtime-validatie is handgeschreven TypeScript, en een test bewijst dat die en het schema het over elke fixture eens zijn.
3. **Geen externe verwijzingen.** Schema's gebruiken alleen lokale `$ref`'s (`#/$defs/...`). `$id` is een URN (`urn:binnenzak:schema:...`), geen URL. De lezer haalt nooit iets op. `$schema` verwijst naar `https://json-schema.org/draft/2020-12/schema`: dat is een identifier, en staat als soort `tekst` in de allowlist van de privacy-guard.
4. **Prototype-vervuiling.** `JSON.parse` maakt van `__proto__` een gewone eigen sleutel. Code mag die niet via `Object.assign`, `for...in` of een eigen deep-merge in een bestaand object kopiëren. Objectspreiding (`{...x}`) en `structuredClone` zijn veilig. Een fixture met `__proto__` en `constructor` test dat.
5. **Onbekende velden** reizen ongewijzigd mee, maar worden nooit getoond, geïnterpreteerd of gelogd.
6. **Versleuteling:** deze spec legt alleen de vorm vast. Een versleutelde payload is ondoorzichtig. Er komt geen eigen cryptografie: #12 gebruikt WebCrypto (AES-GCM).
7. **`history`, `comments` en `lock` bij een versleuteld bestand:** beslist in [ADR-0012](../adr/0012-versleuteld-bestand-verbergt-history-comments-lock.md) (B-24). Ze zitten mee in de ciphertext; in de leesbare envelop staan ze leeg. Zie [`versleuteling.md`](versleuteling.md) §5.
8. **Bestandsnaam:** de app noemt een bestand naar de voornaam (`Sam-gezinsplan.binnenzak`), zoals bij `.gpl`. In een gedeelde map is die naam zichtbaar. Dat verandert hier niet, maar hoort in de DPIA (#32).
9. **Geen kopieën:** geen automatische PDF of preview naast het bestand (B-22).

## 9. JSON Schema's

| Bestand | Inhoud |
|---|---|
| `packages/core/schema/envelope.v1.schema.json` | Envelop, `formatVersion` 1 (§2). `if encryption != null then payload: string else payload: object`. |
| `packages/core/schema/gezinsplan/payload.v1.schema.json` | Gezinsplan versie 1, soepel (§3.3). |
| `packages/core/schema/gezinsplan/payload.v2.schema.json` | Gezinsplan versie 2 (§3.2). Ongewijzigd. |
| `packages/core/schema/gezinsplan/payload.v3.schema.json` | Gezinsplan versie 3 (§3.1.1): als versie 2, met `x`/`y` als `integer` van -5000 tot 5000 en `dependentRequired` voor het paar. Ongewijzigd. |
| `packages/core/schema/gezinsplan/payload.v4.schema.json` | Gezinsplan versie 4 (§3.1): als versie 3, met het optionele `view` als `string` met `enum`. |
| `packages/core/schema/signaleringsplan/payload.v1.schema.json` | Signaleringsplan versie 1 ([`signaleringsplan.md`](signaleringsplan.md) §3.3, #175). `$id` `urn:binnenzak:schema:signaleringsplan:payload:v1`. De schemalimieten (1 tot 12 fasen, 0 tot 40 items per lijst, 0 tot 40 contactpersonen), lengtes in codepunten, geen besturingstekens, de kalenderdatum als patroon (geen `format`), `toon` en `view` als `enum`. Dubbele id's kan JSON Schema niet uitdrukken: die weigert de lezer. |

Dialect JSON Schema 2020-12. Elk schema vermeldt in `$comment` de licentie `CC-BY-4.0` (SPDX-ID, zonder URL).

## 10. Fixtures

In `packages/core/fixtures/`, met **fictieve** gegevens (zoals het voorbeeldplan "Sam"). Nooit echte gegevens.

| Map | Inhoud | Verwachting |
|---|---|---|
| `geldig/` | v4-plan met posities en `view: "tabel"`; v4 zonder weergave; v4 met onbekende velden en `view: "kaarten"`; v3-plan met posities (onderdeel, subonderdeel, op de grens, en een onderdeel zonder positie); v3 zonder posities; v3 met onbekende velden en een positie; v2-plan; v2 met afbeelding; leeg plan; sjabloon; onbekende velden op elk niveau; `history` met precies 200 regels; versleutelde envelop (payload string, met nep-ciphertext); bestand van een andere app | Schema van de eigen versie: geldig. v4: round-trip byte-gelijk. v3: bewaren verschilt alleen in `schemaVersion`. v2: `migrate()` → geldig v4 |
| `oud/` | Envelop v1 met stringdetails, `member-1`/`detail-1`, dubbele ID's, ongeldige kleur; v2 met oude `x`/`y` (decimalen), `width`, `height` en onbekende velden | Schema van de eigen versie geldig; `migrate()` → geldig v4 zonder `x`/`y` en zonder `view` |
| `import/` | `autosave.json` (oud `localStorage`), `plan.gpl`, `plan.dsl.txt` | Import → geldig v4 |
| `toekomst/` | `schemaVersion` 99; `formatVersion` 2 | Alleen-lezen; `nieuwere-envelop` |
| `ongeldig/` | ontbrekende `id`; `id` geen UUID; foute datum; `kind` onbekend; `history` met 201 regels (schema faalt, lezer opent wel); `encryption` gezet met object-payload; externe URL in `photo`; `__proto__`-sleutels; v3-posities buiten de grenzen, als string, half, `null` en met decimalen (schema faalt, lezer opent wel na normalisatie); v4 met `view` onbekend (`"tijdlijn"`), `null` of een getal (schema faalt, lezer opent wel zonder `view`, dus met de mindmap) | Schema: ongeldig |

De bestaande v2- en v3-fixtures blijven ongewijzigd: ze zijn vanaf versie 3 en 4 ook migratiefixtures.

### 10.1 Fixtures van Signaleringsplan

In `packages/core/fixtures/signaleringsplan/`, met de submappen `geldig/`, `ongeldig/`, `toekomst/` en `andere-app/`. De inhoud en de verwachting per map staan in [`signaleringsplan.md`](signaleringsplan.md) §11.1. Fictieve gegevens, telefoonnummers uit de reeks `+32 000 00 00 0x`, markeerteksten (`MARKEER-…`) waar een test moet bewijzen dat iets niet lekt. Aanvullingen op §11.1:

- Waarom `+32 000`: een nummer uit een gewone reeks (bv. de gsm-reeks `+32 470`) kan bij een echte persoon horen. Dan staat het nummer van iemand die er niets mee te maken heeft in een open spec (B-21), in de repo en in de uitvoer van tests en CI (ADR-0001). Na de landcode `+32` volgt het nationale nummer zonder de `0` die je binnen België vooraan kiest (ITU-T E.164); dat nationale nummer begint in het Belgische nummerplan nooit met `0`. Een nummer dat begint met `+32 000` of `+32 (0)000` kan dus niet bestaan, en het haalt toch het patroon van het veld `telefoon` (alleen `+`, cijfers, spatie, `(`, `)`, `.`, `/` en `-`). Gebruik in fixtures, tests en voorbeelden in de docs alleen die reeks.
- De dubbele id's (`ongeldig/dubbele-id*`) zijn geldig volgens het schema en ongeldig voor de lezer: JSON Schema kan uniciteit over het hele bestand niet uitdrukken.
- `geldig/opmaak-buiten-subset.verwacht.json` legt de verwachte uitvoer van de sanitizer per item vast.
- `geldig/markeerteksten.binnenzak` is de onversleutelde bron van `geldig/versleuteld.binnenzak`; `geldig/versleuteld-onbekend-naast-ciphertext.binnenzak` is daar een kopie van met een onbekend veld naast de ciphertext (ADR-0016).
- `toekomst/schema-2.binnenzak` opent alleen-lezen; `toekomst/schema-2-andere-vorm.binnenzak` past niet in het schema van versie 1 en geeft `nieuwere-payload` zonder plan; `toekomst/sjabloon-schema-2.binnenzak` geeft `nieuwere-payload`.
- `geldig/lang.binnenzak` en `geldig/twaalf-fasen.binnenzak` komen uit `scripts/maak-signaleringsplan-fixtures.mjs`, de versleutelde uit `scripts/maak-versleutelde-fixture.mjs --app signaleringsplan`. Beide scripts maken een fixture eenmalig en overschrijven nooit.

## 11. Testgevallen

1. Elke fixture in `geldig/` en `oud/` valideert tegen de envelop en tegen het payloadschema van haar `app`/`schemaVersion` (Ajv, alleen in tests). Elke fixture in `ongeldig/` faalt.
2. De runtime-validatie in `@binnenzak/core` geeft voor elke fixture hetzelfde oordeel als Ajv.
3. `migrate(n, payload)` op elke fixture in `oud/` geeft een payload die tegen v4 valideert, met alleen unieke UUID's en zonder oude `x`/`y`.
4. `migrate()` is idempotent op een payload van de huidige versie en verandert die niet. Migratie 2 → 3 is puur, maakt geen id's en behoudt `width`, `height`, onbekende velden en de volgorde. Migratie 3 → 4 geeft op elke v3-fixture een diep gelijke payload.
5. Lezen en schrijven zonder wijziging geeft dezelfde tekst terug (round-trip) voor een v4-bestand, met en zonder `view`. Een v3-bestand geeft dezelfde tekst met `schemaVersion` 4. Een v2-bestand geeft de gemigreerde envelop: alleen `schemaVersion` en de oude `x`/`y` verschillen.
6. Onbekende velden op envelop, payload, aspect, detail, sectie en persoon blijven behouden na lezen, wijzigen en schrijven.
7. `schemaVersion` 99 geeft `readOnly: true`, een ongewijzigde payload, en de store schrijft niets naar `localStorage`.
8. `formatVersion` 2, `andere-app`, `versleuteld`, `geen-json` en `te-groot` geven de juiste foutcode, en de foutmelding en de log bevatten geen enkele waarde uit het bestand (test met een unieke markeertekst in elk veld).
9. `history` met 205 regels wordt bij bewaren 200 regels, met één samenvattingsregel zonder inhoud.
10. Een sjabloon openen geeft een nieuw document met een nieuwe `id` en lege `history`, `comments` en `lock`.
11. `localStorage`-migratie: (a) alleen de oude sleutel → nieuwe sleutel geschreven, oude weg; (b) beide sleutels → nieuwe gebruikt, niets gewijzigd; (c) schrijven faalt (`QuotaExceededError`) → oude sleutel terug, plan in het geheugen; (d) oude inhoud onleesbaar → blijft staan, leeg plan; (e) tweede start doet niets.
12. `.gpl` en DSL importeren via de fixtures in `import/` geeft een geldige v4-envelop.
13. Een payload met een externe afbeelding of een `javascript:`-link wordt bij lezen én schrijven gesaniteerd: het geschreven bestand bevat geen `http(s)://` in een `src`.
14. `__proto__` in de payload verandert `Object.prototype` niet.
15. De schrijver schrijft geldige JSON zonder BOM, met `\n` op het einde, en het MIME-type `application/vnd.binnenzak+json`.
16. Posities (versie 3): de testgevallen van [`mindmap-bewerken.md`](mindmap-bewerken.md) §15.1 (normalisatie per geval, opslaan en heropenen, versleuteling, store-acties en gedeeld toestel).
17. Weergave (versie 4, #158): elke `ongeldig/weergave-*` faalt in Ajv, opent zonder `view` en zonder log, en wordt bewaard zonder `view`; een v5-plan met een onbekende `view` opent alleen-lezen met een onaangeroerde payload; in een versleuteld bestand staan `view` en de waarde niet leesbaar naast de ciphertext; Ajv en de runtime-validatie zijn het eens over gemuteerde waarden (`null`, getal, lijst, object, hoofdletters, `__proto__`, een lange string).

## 12. Bewust niet in deze spec

Versleuteling zelf (#12), de opslag-API en IndexedDB (#11), invulling van `lock` (#23), van `history` en `comments` (#24), sjablonenbeheer (#27), de PWA-`file_handlers`-registratie (hoort bij de shell en het manifest), en een ZIP-container (een latere `formatVersion`).

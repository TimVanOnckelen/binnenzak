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

## 2. De envelop (`formatVersion` 1)

```jsonc
{
  "formatVersion": 1,
  "app": "gezinsplan",
  "schemaVersion": 2,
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
| `app` | string | ja | Patroon `^[a-z][a-z0-9-]{0,31}$`. Bekend: `gezinsplan`. |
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

Een bestand met `kind: "template"` wordt niet als zichzelf bewerkt. Bij openen maakt de app er een nieuw document van: een nieuwe `id`, `kind: "document"`, `createdAt` en `updatedAt` op nu, en `lock: null`, `history: []`, `comments: []`. De payload en onbekende velden blijven. Sjablonen beheren hoort bij [#27](https://github.com/TimVanOnckelen/binnenzak/issues/27).

## 3. De payload van Gezinsplan

### 3.1 `schemaVersion` 2 (huidig)

```jsonc
{
  "familyMember": { "id": "uuid", "name": "Sam", "photo": "data:image/png;base64,..." },
  "aspects": [
    {
      "id": "uuid", "title": "School / Werk", "color": "#FF6B6B",
      "x": 120, "y": 80, "width": 320, "height": 240,
      "details": [
        { "id": "uuid", "content": "<p>...</p>", "startNewRow": true,
          "sections": [ { "id": "uuid", "title": "CAW", "content": "<p>...</p>" } ] }
      ],
      "subAspects": [ /* zelfde vorm als een aspect */ ]
    }
  ]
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
| `aspect.x`, `.y`, `.width`, `.height` | number | nee | Eindig getal. |
| `aspect.details[]` | array van detail | ja | |
| `aspect.subAspects[]` | array van aspect | nee | De app toont één niveau. Diepere niveaus blijven bewaard, maar worden niet getoond. |
| `detail.id` | UUID | ja | Uniek in het hele bestand. |
| `detail.content` | string (HTML) | ja | Subset van de sanitizer (`src/sanitize.ts`). Afbeeldingen alleen als data-URL. |
| `detail.startNewRow` | boolean | nee | Standaard `true`. |
| `detail.sections[]` | array | nee | `{ id: UUID, title: string, content: HTML }` |

Ten opzichte van het oude `FamilyPlan` staan `id`, `createdAt` en `updatedAt` **niet** in de payload: die horen in de envelop. Elke `id` is een UUID en uniek in het bestand (ADR-0003 punt 3).

Het JSON Schema kan niet controleren of HTML veilig is. **Een geldig bestand is niet per se een veilig bestand** (§6).

### 3.2 `schemaVersion` 1 (oud)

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
| > 30 MB | De lezer weigert het bestand (`te-groot`). Zo'n bestand komt niet uit onze schrijver en kan de tab laten vastlopen. *Te bevestigen door een mens.* |

## 7. Foutgevallen

Een lezer geeft een fout met een **code**. De melding in de UI komt uit een vaste tekst per code. Een fout, log of diagnoserapport bevat **nooit** inhoud, namen, veldwaarden of JSON-paden met onbekende sleutels (ADR-0001, B-16).

| Code | Wanneer | Gedrag | Melding (nl-BE) |
|---|---|---|---|
| `te-groot` | > 30 MB | Weigeren | Dit bestand is te groot om te openen. |
| `geen-json` | Geen geldige JSON of UTF-8 | Weigeren | Dit bestand kon niet geopend worden. Is het een `.binnenzak`- of `.gpl`-bestand? |
| `geen-envelop` | JSON zonder geldige `formatVersion`, of geen object | Weigeren (behalve het `.gpl`-importpad) | idem |
| `nieuwere-envelop` | `formatVersion` > 1 | Weigeren | Dit bestand is gemaakt met een nieuwere versie van binnenzak. Werk de app bij en probeer opnieuw. |
| `andere-app` | `app` ≠ `gezinsplan` | Weigeren | Dit bestand hoort bij een andere binnenzak-app. |
| `versleuteld` | `encryption` ≠ `null` | Weigeren tot #12 | Dit bestand is versleuteld. Openen van versleutelde bestanden kan nog niet. |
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
7. **Versleuteling en samenwerken:** volgens [ADR-0012](../adr/0012-versleuteld-bestand-verbergt-history-comments-lock.md) (aanvaard, B-24) gaan `history`, `comments` en `lock` bij een versleuteld bestand mee in de ciphertext. Tot de versleutelde schrijver van #12 op `main` staat, weigert de schrijver een envelop met `encryption` en niet-lege `history`, `comments` of `lock` (#24).
8. **Bestandsnaam:** de app noemt een bestand naar de voornaam (`Sam-gezinsplan.binnenzak`), zoals bij `.gpl`. In een gedeelde map is die naam zichtbaar. Dat verandert hier niet, maar hoort in de DPIA (#32).
9. **Geen kopieën:** geen automatische PDF of preview naast het bestand (B-22).

## 9. JSON Schema's

| Bestand | Inhoud |
|---|---|
| `packages/core/schema/envelope.v1.schema.json` | Envelop, `formatVersion` 1 (§2). `if encryption != null then payload: string else payload: object`. |
| `packages/core/schema/gezinsplan/payload.v1.schema.json` | Gezinsplan versie 1, soepel (§3.2). |
| `packages/core/schema/gezinsplan/payload.v2.schema.json` | Gezinsplan versie 2 (§3.1). |

Dialect JSON Schema 2020-12. Elk schema vermeldt in `$comment` de licentie `CC-BY-4.0` (SPDX-ID, zonder URL).

## 10. Fixtures

In `packages/core/fixtures/`, met **fictieve** gegevens (zoals het voorbeeldplan "Sam"). Nooit echte gegevens.

| Map | Inhoud | Verwachting |
|---|---|---|
| `geldig/` | v2-plan; v2 met afbeelding; leeg plan; sjabloon; onbekende velden op elk niveau; `history` met precies 200 regels; versleutelde envelop (payload string, met nep-ciphertext); bestand van een andere app | Schema: geldig |
| `oud/` | Envelop v1 met stringdetails, `member-1`/`detail-1`, dubbele ID's, ongeldige kleur | Schema v1 geldig; `migrate()` → geldig v2 |
| `import/` | `autosave.json` (oud `localStorage`), `plan.gpl`, `plan.dsl.txt` | Import → geldig v2 |
| `toekomst/` | `schemaVersion` 99; `formatVersion` 2 | Alleen-lezen; `nieuwere-envelop` |
| `ongeldig/` | ontbrekende `id`; `id` geen UUID; foute datum; `kind` onbekend; `history` met 201 regels (schema faalt, lezer opent wel); `encryption` gezet met object-payload; externe URL in `photo`; `__proto__`-sleutels | Schema: ongeldig |

## 11. Testgevallen

1. Elke fixture in `geldig/` en `oud/` valideert tegen de envelop en tegen het payloadschema van haar `app`/`schemaVersion` (Ajv, alleen in tests). Elke fixture in `ongeldig/` faalt.
2. De runtime-validatie in `@binnenzak/core` geeft voor elke fixture hetzelfde oordeel als Ajv.
3. `migrate(1, payload)` op elke fixture in `oud/` geeft een payload die tegen v2 valideert, met alleen unieke UUID's.
4. `migrate()` is idempotent op een v2-payload en verandert die niet.
5. Lezen en schrijven zonder wijziging geeft dezelfde JSON terug (round-trip), behalve `updatedAt`.
6. Onbekende velden op envelop, payload, aspect, detail, sectie en persoon blijven behouden na lezen, wijzigen en schrijven.
7. `schemaVersion` 99 geeft `readOnly: true`, een ongewijzigde payload, en de store schrijft niets naar `localStorage`.
8. `formatVersion` 2, `andere-app`, `versleuteld`, `geen-json` en `te-groot` geven de juiste foutcode, en de foutmelding en de log bevatten geen enkele waarde uit het bestand (test met een unieke markeertekst in elk veld).
9. `history` met 205 regels wordt bij bewaren 200 regels, met één samenvattingsregel zonder inhoud.
10. Een sjabloon openen geeft een nieuw document met een nieuwe `id` en lege `history`, `comments` en `lock`.
11. `localStorage`-migratie: (a) alleen de oude sleutel → nieuwe sleutel geschreven, oude weg; (b) beide sleutels → nieuwe gebruikt, niets gewijzigd; (c) schrijven faalt (`QuotaExceededError`) → oude sleutel terug, plan in het geheugen; (d) oude inhoud onleesbaar → blijft staan, leeg plan; (e) tweede start doet niets.
12. `.gpl` en DSL importeren via de fixtures in `import/` geeft een geldige v2-envelop.
13. Een payload met een externe afbeelding of een `javascript:`-link wordt bij lezen én schrijven gesaniteerd: het geschreven bestand bevat geen `http(s)://` in een `src`.
14. `__proto__` in de payload verandert `Object.prototype` niet.
15. De schrijver schrijft geldige JSON zonder BOM, met `\n` op het einde, en het MIME-type `application/vnd.binnenzak+json`.

## 12. Bewust niet in deze spec

Versleuteling zelf (#12), de opslag-API en IndexedDB (#11), invulling van `lock` (#23), van `history` en `comments` (#24), sjablonenbeheer (#27), de PWA-`file_handlers`-registratie (hoort bij de shell en het manifest), en een ZIP-container (een latere `formatVersion`).

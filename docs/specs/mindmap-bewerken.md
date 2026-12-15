# Spec: de mindmap bewerken (posities in het plan, bewerken in de bubble)

- **Status:** Aanvaard door de PO (2026-12-15, comment "Ok" op PR #144), bij [#130](https://github.com/TimVanOnckelen/binnenzak/issues/130). De keuzes staan in **B-54** in [`beslissingen.md`](beslissingen.md) en zijn hieronder gemarkeerd met *(B-54)*.
- **Gebruikt door:** de kern (#130 deel 2: formaat, normalisatie en store), slepen en verplaatsen (#131), bewerken in de bubble (#132), afdruk, export, tablet en smartphone (#133), en de PDF van [#28](https://github.com/TimVanOnckelen/binnenzak/issues/28).
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md), [ADR-0006](../adr/0006-samenwerken-asynchroon-via-organisatiecloud.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [ADR-0012](../adr/0012-versleuteld-bestand-verbergt-history-comments-lock.md), [ADR-0016](../adr/0016-onbekende-envelopvelden-bij-versleuteld-bestand.md); B-01, B-06, B-09, B-13, B-17, B-18, B-21, B-53. Bij twijfel wint een aanvaarde ADR.
- **Licentie:** §2 en §3 (het positiemodel en de schemaversie) horen bij de open bestandsspec en vallen onder CC BY 4.0, zoals [`bestandsformaat.md`](bestandsformaat.md) (B-21).

De woorden **moet**, **mag** en **mag niet** zijn normatief.

## 0. Samenvatting

- Een onderdeel (aspect) of subonderdeel mag een **positie** hebben: `x` en `y`, gehele getallen in **werkvlak-eenheden**, tussen **-5000 en 5000**. Een onderdeel zonder positie staat op de plek van de automatische schikking.
- Een positie is de **linkerbovenhoek van de kaart**. Bij een onderdeel is ze relatief tegenover het **midden van de naamkaart**. Bij een subonderdeel is ze relatief tegenover de **linkerbovenhoek van zijn onderdeel**: een subonderdeel verhuist mee met zijn onderdeel.
- **`schemaVersion` wordt 3.** De velden `x` en `y` bestonden al in versie 2, maar zonder betekenis, en de vroegere app schreef er waarden in een ander assenstelsel in. Migratie 2 → 3 wist ze. Een app die alleen versie 2 kent, opent een v3-bestand alleen-lezen (ADR-0003 punt 4). Er is **geen nieuwe ADR** nodig.
- De posities zitten in de payload, dus in een versleuteld bestand in de ciphertext (ADR-0012, ADR-0016). Er komt niets bij in de envelop.
- Bij samenvoegen is een positie één waarde per stabiele ID (ADR-0006). Verschillen ze aan beide kanten, dan kiest de gebruiker, in één keuze voor alle posities samen (§5).
- Eén sleepbeweging is één undo-stap. Pijltjesaanslagen op dezelfde kaart binnen het bestaande venster van 1,5 s zijn samen één stap. "Automatisch schikken" is één stap.
- Geen nieuwe dependency, geen nieuw domein, geen layout-cache in `localStorage` of IndexedDB.

## 1. Begrippen

| Woord | Betekenis |
|---|---|
| Werkvlak | De bewerkweergave van de mindmap uit B-53: een vlak met stippen en een stippellijn die de rand van het afdrukblad toont. |
| Blad | Het afdrukvoorbeeld en de afdruk: wit, met de zachte kleuren (B-53). Blad en werkvlak gebruiken **dezelfde** indeling (§2.6). |
| Kaart of bubble | De weergave van één onderdeel (aspect) of subonderdeel. De naamkaart in het midden is de persoon (`familyMember`). |
| Werkvlak-eenheid | Eén CSS-pixel van de indeling bij zoom 100 %, vóór het schalen naar het scherm of het papier. Dezelfde eenheid als `computeLayout` in `PlanPreview.tsx` vandaag gebruikt. |
| Automatische schikking | De indeling die `computeLayout` vandaag berekent: onderdelen afwisselend rechts en links van de naam, subonderdelen eronder. |

## 2. Positiemodel

### 2.1 Coördinatenstelsel

- **Oorsprong** voor een onderdeel op het eerste niveau (`aspects[]`): het **midden van de naamkaart**. De x-as wijst naar rechts, de y-as naar beneden (zoals CSS).
- **Oorsprong** voor een subonderdeel (`aspects[].subAspects[]`): de **linkerbovenhoek van zijn onderdeel**, zoals dat werkelijk getekend wordt (met eigen positie of automatisch).
- Het punt dat `x` en `y` beschrijven, is de **linkerbovenhoek van de kaart**. Waarom geen middelpunt: een kaart groeit naar beneden als je tekst toevoegt. Met de linkerbovenhoek blijft de titel staan waar de gebruiker hem neerzette.
- **Eenheid:** werkvlak-eenheden (§1). De eenheid hangt niet af van het papierformaat, de oriëntatie, de zoom of het scherm.

Waarom de naam als oorsprong en niet een hoek van het blad: het blad groeit en krimpt met de inhoud en het papier (§2.6). Het midden van de naamkaart ligt altijd vast, ook als de naam langer wordt.

Waarom een subonderdeel relatief tegenover zijn onderdeel: wie een onderdeel versleept, verwacht dat zijn subonderdelen meekomen. Zo kunnen een verplaatst onderdeel en een verplaatst subonderdeel ook nooit botsen bij samenvoegen (§5).

### 2.2 Velden en grenzen

Op elk aspect, op elk niveau:

| Veld | Type | Verplicht | Regels |
|---|---|---|---|
| `x` | integer | nee | `-5000 ≤ x ≤ 5000` |
| `y` | integer | nee | `-5000 ≤ y ≤ 5000` |

- `x` en `y` komen **samen** voor of allebei niet. Een aspect met maar één van de twee is ongeldig volgens het schema (§3.3) en wordt bij het lezen genormaliseerd (§2.3).
- **Geen positie** = beide velden ontbreken. Een schrijver **mag niet** `null` schrijven. Een lezer **moet** `null` behandelen als "geen positie" (§2.3).
- `width` en `height` blijven wat ze in versie 2 waren: optionele eindige getallen, die de app niet gebruikt. Formaat wijzigen valt buiten deze spec (§11).
- De naamkaart (`familyMember`) heeft **geen** positie: zij is de oorsprong.

Waarom ±5000: een groot plan in de automatische schikking komt tot ongeveer ±1500 (12 onderdelen met lange teksten). ±5000 laat veel ruimte en houdt het blad begrensd: een vervalst bestand met `x: 1e308` kan zo geen blad maken waar de afdruk of de PNG-export op vastloopt (§8 punt 2).

### 2.3 Normalisatie

Een lezer **moet** posities normaliseren **vóór** de schemacontrole, zoals hij dat met een onveilige foto doet (`dropUnsafePhoto`). Een plan met een rare positie opent dus, maar zonder die rare positie. Ook `normalizePlanReport()` past dezelfde regels toe, zodat een positie die in het geheugen ontstond (slepen, store-actie) altijd geldig wordt weggeschreven.

Per aspect, voor het paar (`x`, `y`):

| Invoer | Resultaat | Waarom |
|---|---|---|
| Beide ontbreken | Geen positie, niets bijgeschreven | Automatische schikking |
| `null` (een of beide) | Beide velden weg | "Geen positie" |
| Een string (`"12"`), boolean, object of array | Beide velden weg | Geen stille omzetting van tekst naar getal |
| `NaN`, `Infinity`, `-Infinity` (alleen in het geheugen; JSON kent ze niet) | Beide velden weg | Niet eindig |
| Maar één van de twee is een eindig getal | Beide velden weg | Een halve positie heeft geen betekenis |
| Eindig getal buiten [-5000, 5000] | Geklemd tot -5000 of 5000 | De gebruiker verliest zijn schikking niet helemaal |
| Eindig getal met decimalen | Afgerond met `Math.round` | Gehele getallen in het bestand: kleiner en diffbaar |
| `-0` | `0` | Eén schrijfwijze |

- Klemmen gebeurt **na** afronden.
- Een gewijzigde of verwijderde positie leidt **niet** tot een melding: posities zijn geen inhoud, en de gebruiker kan altijd "Automatisch schikken".
- De normalisatie raakt **geen** andere velden en behoudt onbekende velden (ADR-0003 punt 5).
- Een functie `normalizePosition(x: unknown, y: unknown): { x: number; y: number } | undefined` doet dit, puur en zonder DOM. Alle paden (lezen, `normalizePlanReport`, store-acties) gebruiken ze.

### 2.4 Mix van verplaatste en niet-verplaatste kaarten

1. De app berekent eerst de **automatische schikking voor alle kaarten**, ook voor kaarten met een eigen positie, met de gemeten maten zoals vandaag.
2. Daarna krijgt elk onderdeel **met** positie zijn eigen plek: linkerbovenhoek = (`x`, `y`) tegenover het midden van de naamkaart.
3. Een subonderdeel **met** positie komt op linkerbovenhoek van zijn onderdeel + (`x`, `y`).
4. Een subonderdeel **zonder** positie behoudt de afstand die de automatische schikking het tot zijn onderdeel gaf, en verhuist zo mee met een verplaatst onderdeel.

Gevolg: een kaart verslepen laat **alle andere kaarten staan**. Een verplaatste kaart laat een gat achter in haar kolom; de rest schuift niet op. Dat is bewust: kaarten die vanzelf verspringen, zijn verwarrend.

Een **nieuw** onderdeel heeft geen positie en komt op zijn automatische plek. Een onderdeel **verwijderen** verwijdert zijn positie mee.

De verbindingslijn van de naam naar een onderdeel vertrekt aan de kant waar het midden van de kaart ligt: rechts als het midden van de kaart `≥ 0` is, anders links. Die regel geldt voor elke kaart, met of zonder positie. Bouw: #131.

### 2.5 Overlap

- Er is **geen** automatische botsingscontrole. Een kaart die groeit (meer tekst) of verplaatst wordt, mag een andere overlappen.
- Tekenvolgorde: de volgorde van het plan (onderdeel, dan zijn subonderdelen). De kaart die bewerkt, gesleept of gefocust wordt, staat tijdelijk bovenaan, zodat ze altijd volledig zichtbaar is (WCAG 2.4.11, §7).
- De oplossing voor de gebruiker is verslepen of "Automatisch schikken".

### 2.6 Papierformaat, oriëntatie en het blad

- Posities veranderen **nooit** door een ander papierformaat (A4/A3) of een andere oriëntatie. Alleen het blad verandert.
- Het blad is, zoals vandaag in `computeLayout`: de omhullende rechthoek van alle kaarten, met een marge van 40, minstens 1000 breed, en daarna vergroot tot de verhouding van het papier.
- De stippellijn op het werkvlak (B-53) is de rand van dat blad.
- **Plaats van de bediening (PO, 2026-12-15).** De sleepgreep en de menuknop zitten in de kop van elke kaart (§6.4) en liggen dus altijd binnen de rechthoek van die kaart. De rechthoek van een kaart (voor overlap, grenzen en het blad) is daardoor dezelfde als zonder bediening. De kop is wel iets hoger (minstens 30 px) en de titel is links en rechts 30 px smaller; de indeling wordt gemeten, dus dit is vanzelf verwerkt. Bij afdruk en export (`.pv-exporting`) verdwijnt de bediening; de gereserveerde ruimte blijft, zodat de indeling niet verandert.
- **Schaal na een verplaatsing (#131).** Groeit of krimpt het blad door een verplaatsing, dan blijft de schaal op het scherm staan: de kaarten behouden hun grootte en de weergave verspringt niet. De schaal wordt pas opnieuw berekend bij "Hele mindmap tonen" (knop of toets 0), bij "Automatisch schikken" en als de weergave voor het eerst wordt opgebouwd. Gekozen boven het onder de aanwijzer houden van de losgelaten kaart: eenvoudiger, en het blad (de stippellijn) volgt de nieuwe grenzen wel meteen.
- Bij het afdrukken en exporteren schaalt het blad naar de pagina. Alles staat dus altijd op de pagina, maar kaarten ver uit elkaar maken het geheel kleiner. Dat is aanvaard (zie risico's in §10).

## 3. Schemaversie

### 3.1 Beslissing: `schemaVersion` 3

De payload van Gezinsplan gaat naar **`schemaVersion` 3**, met `migrate()` van 2 naar 3.

Waarom niet additief binnen versie 2:
- `aspect.x` en `aspect.y` bestaan al in versie 2, als "eindig getal", zonder betekenis. De vroegere app (vóór commit `4206b7a`) schreef er wel waarden in: het midden van de kaart in het viewBox-stelsel van de oude SVG-mindmap. Die waarden zijn bij de import uit `localStorage`, `.gpl` en DSL bewaard gebleven (migratie 1 → 2 behoudt eindige `x`/`y`).
- Krijgen `x`/`y` binnen versie 2 een betekenis, dan staan de kaarten van zulke plannen plots op een willekeurige plek. Een nieuwe betekenis voor een bestaand veld is precies waarvoor ADR-0003 punt 4 een nieuwe versie met migratie vraagt.

Overwogen en niet gekozen: **een nieuw veld (`position: { x, y }`) additief binnen versie 2**, met `x`/`y` als verouderde velden die blijven maar niet gebruikt worden. Voordelen: geen migratie, oudere apps kunnen zo'n plan nog bewerken (ze bewaren het onbekende veld), en een bestaand bestand blijft gekoppeld (§3.4). Nadelen: twee paar coördinaten in de open spec, waarvan één paar dood, en het gepubliceerde v2-schema verandert achteraf. Wil de PO liever dit alternatief, dan is dat een keuze binnen ADR-0003 en vraagt het ook geen ADR. *(B-54)*

### 3.2 Migratie 2 → 3

`migrate2to3(payload)`:
1. Verwijder `x` en `y` van **elk** aspect, op **elk** niveau (`aspects[]`, `subAspects[]` en dieper).
2. Laat al het andere ongewijzigd: `width`, `height`, onbekende velden, volgorde van de velden en arrays.

De migratie is puur (geen DOM, geen opslag), zoals `bestandsformaat.md` §4 vraagt. Ze maakt geen nieuwe id's. Een v2-payload zonder `x`/`y` komt er identiek uit, met alleen een andere `schemaVersion` in de envelop.

De keten 1 → 2 → 3 blijft één pad: een oud plan uit `localStorage`, `.gpl` of DSL verliest zijn oude `x`/`y` ook.

### 3.3 Het schema van versie 3

- Nieuw bestand `packages/core/schema/gezinsplan/payload.v3.schema.json`, `$id` `urn:binnenzak:schema:gezinsplan:payload:3`, gelijk aan versie 2 behalve het aspect:
  ```json
  "x": { "type": "integer", "minimum": -5000, "maximum": 5000 },
  "y": { "type": "integer", "minimum": -5000, "maximum": 5000 }
  ```
  plus `"dependentRequired": { "x": ["y"], "y": ["x"] }` op het aspect.
- `payload.v2.schema.json` en `payload.v1.schema.json` blijven **ongewijzigd** (ADR-0003: elke versie voor altijd).
- De runtime-validatie `isValidPayloadV3` in `apps/gezinsplan/src/format/gezinsplan.ts` spiegelt dat schema exact. Een test bewijst dat Ajv en de runtime-validatie het eens zijn over elke fixture en over gemuteerde payloads (zoals vandaag voor versie 2).
- Een geldig schema is nog altijd geen veilig bestand: HTML gaat door de sanitizer (`bestandsformaat.md` §8.1).

### 3.4 Gevolgen van de nieuwe versie

| Geval | Gedrag |
|---|---|
| De nieuwe app opent een v1- of v2-bestand | Migreert naar 3, `migratedFrom` = 1 of 2. Zoals voor elk gemigreerd bestand koppelt de app het bestand **niet** voor overschrijven (`canLinkOpenedFile` in `fileStorage.ts`): de gebruiker bewaart het bewust opnieuw. Dat geldt eenmalig voor elk bestaand `.binnenzak`-bestand. |
| De nieuwe app opent een plan uit IndexedDB met versie 2 | Migreert in het geheugen. De autosave schrijft versie 3 pas na de volgende wijziging. Er komen geen posities bij. |
| Een oudere app (kent alleen versie 2) opent een v3-bestand | Alleen-lezen, met de bestaande melding `nieuwere-payload` (ADR-0003 punt 4). Ze schrijft het niet terug. |
| Een app opent `schemaVersion` 99 | Ongewijzigd: alleen-lezen. De bestaande fixture `toekomst/schema-99.binnenzak` blijft groen. |

### 3.5 Aan te passen bestanden (deel 2 van #130)

| Bestand | Wat |
|---|---|
| `docs/specs/bestandsformaat.md` | §2 voorbeeld (`schemaVersion` 3); §3.1 wordt versie 3 met `x`/`y` volgens §2 van deze spec en een verwijzing hierheen; versie 2 wordt §3.2 "oud", versie 1 §3.3; §4 migratie 2 → 3; §9 het nieuwe schema; §10 de nieuwe fixtures; §11 de nieuwe testgevallen. |
| `packages/core/schema/gezinsplan/payload.v3.schema.json` | Nieuw (§3.3). |
| `packages/core/src/testkit.ts` | `gezinsplanV3` in `schemas` en `ajvValidate`; `ajvPayloadValid` kent versie 3. |
| `apps/gezinsplan/src/format/gezinsplan.ts` | `CURRENT_SCHEMA_VERSION = 3`; `isValidPayloadV3`; `migrate2to3` in `STEPS`; posities normaliseren vóór de schemacontrole, ook in het alleen-lezen-pad (op de kopie). |
| `apps/gezinsplan/src/positions.ts` | Nieuw, puur: grenzen, `normalizePosition`, en de recepten voor de store (§6.3). |
| `apps/gezinsplan/src/model.ts` | `normalizePlanReport` gebruikt `normalizePosition`. |
| `apps/gezinsplan/src/usePlanStore.ts` | Store-acties (§6.3). |
| Fixtures in `packages/core/fixtures/` | Zie §12.1. |
| Tests | `format/gezinsplan.test.ts`, `format/versleuteling.test.ts`, `positions.test.ts` (nieuw), `usePlanStore.test.tsx`, `deviceMode.test.tsx`; en tests die vandaag `schemaVersion: 2` verwachten bij het schrijven: `format/storageMigration.test.ts`, `usePlanStore.test.tsx`, `e2e/bestandsformaat.spec.ts`. |

Niet aan te passen: de envelop (`envelope.v1.schema.json`, `envelope.ts`), de versleuteling (`fileCrypto.ts`, `recordCrypto.ts`) en `scripts/maak-versleutelde-fixture.mjs` (die fixture blijft versie 2 en migreert bij het openen).

## 4. Versleuteld bestand

- Posities staan in `payload.aspects[...]`. In een versleuteld bestand is de hele payload ciphertext (`versleuteling.md` §5). Er komt **niets** over posities in de leesbare envelop, ook geen vlag als "heeft eigen schikking".
- Het lokale record in IndexedDB is versleuteld met de toestelsleutel (laag 1). De posities zitten mee in dat record, zoals de rest van het plan.
- Er is geen apart veld en geen aparte opslag voor de schikking. Dus ook geen uitzondering zoals B-30.
- Test: een plan met een herkenbare positie (bv. `x: 4321`, `y: -1234`) versleutelen. Het bestand bevat dan nergens `"x": 4321`, `"x":4321`, `4321` naast een `"x"`-sleutel of `-1234`. Zoek op de JSON-vorm met aanhalingstekens en dubbelpunt: base64 bevat die tekens nooit. Een los getal als `4321` kan wel toevallig in base64 staan.

## 5. Samenvoegen (ADR-0006, voor #23)

Het samenvoegscherm zelf hoort bij #23. Deze regel staat letterlijk in de body van [#23](https://github.com/TimVanOnckelen/binnenzak/issues/23), in de sectie "Uit #130: samenvoegen van posities" (een sectie in de body in plaats van een comment, zodat wie #23 bouwt de regel niet tussen de reacties moet zoeken):

> **Posities (spec `mindmap-bewerken.md` §5).** Een positie is het paar (`x`, `y`) van een aspect, en hoort bij de stabiele `id` van dat aspect. Het paar is één waarde: x van de ene versie en y van de andere worden nooit gemengd. "Geen positie" is ook een waarde.
> 1. Alleen één kant wijzigde de positie tegenover de gemeenschappelijke basis: neem die kant, automatisch.
> 2. Beide kanten kwamen op dezelfde waarde uit: geen conflict.
> 3. Beide kanten wijzigden ze verschillend: een conflict. Alle positieconflicten van één samenvoeging vormen **samen één keuze** ("Schikking van mijn versie" of "Schikking van de andere versie"), met mijn versie voorgeselecteerd. Geen keuze per kaart.
> 4. Een positie en een tekstwijziging op hetzelfde aspect zijn **geen** conflict: het zijn verschillende eigenschappen.
> 5. Een aspect verwijderd aan de ene kant en verplaatst aan de andere: de algemene regel voor "verwijderd tegenover gewijzigd" van #23 geldt. Verplaatsen telt als wijzigen.
> 6. "Automatisch schikken" aan één kant is voor elk aspect "positie gewist": regels 1 tot 3 gelden per aspect, en eventuele conflicten vallen onder de ene keuze van regel 3.
> 7. Een subonderdeel heeft een positie tegenover zijn onderdeel. Een onderdeel verplaatsen aan de ene kant en zijn subonderdeel aan de andere kant is dus geen conflict.
> 8. Een subonderdeel dat naar een ander onderdeel verhuist (andere ouder), verliest zijn positie: de oude offset had betekenis tegenover de oude ouder.
> 9. Is er geen gemeenschappelijke basis, dan is elk verschil een conflict onder regel 3.
>
> Er komt geen tijdstempel per positie: "de recentste wint" zou een echt conflict stil oplossen, en ADR-0006 laat de gebruiker kiezen.

Regel 8 geldt ook buiten het samenvoegen: wie in de app een subonderdeel naar een ander onderdeel verplaatst, wist zijn positie (store-recept, §6.3).

## 6. Bewerken in de bubble en undo/redo

### 6.1 Wat je in de bubble bewerkt (B-53, #132)

Een klik op een kaart (zonder slepen, §7.2) of **Enter** op een gefocuste kaart opent ze in bewerkmodus, **in de kaart zelf**:

| Deel | In de kaart | Hoe |
|---|---|---|
| Titel | Ja | Een tekstveld zonder opmaak. |
| Tekstblokken (`details[]`) | Ja: bewerken, toevoegen, verwijderen | De bestaande `RichText`-editor en dezelfde sanitizer (`sanitize.ts`). Geen nieuwe HTML-route. |
| Kolommen (`sections[]`) | Ja: bewerken; toevoegen en verwijderen via het kaartmenu | Idem `RichText`. |
| Kleur | Via het kaartmenu | De bestaande kleurkeuze uit `COLORS`; de normalisatie controleert de hexcode. |
| Subonderdeel toevoegen, onderdeel verwijderen, volgorde | Via het kaartmenu | De bestaande acties van `components/DomainEditor.tsx`, met de bestaande melding "ongedaan maken" na verwijderen. |
| Naam en foto van de persoon | Op de naamkaart, zoals de titel | De bestaande fotocontrole. |

- In bewerkmodus wordt de kaart groter (B-53): een veld voor de titel, één veld per tekstblok en per kolom, en onderaan de knop **"Klaar"**.
- **"Klaar"** en **Escape** sluiten de bewerkmodus en zetten de focus terug op de kaart. Een klik buiten de kaart, of Tab uit de kaart, sluit ze ook. Waar de focus dan naartoe gaat, staat in §6.5; welke Escape wat sluit, in §6.4.
- **Sluiten bewaart altijd.** Elke wijziging gaat al tijdens het typen via `update` naar de store; "Klaar", Escape, een klik buiten de kaart en Tab sluiten alleen de weergave. Er is dus geen "annuleren" en er gaat niets verloren: wie een wijziging niet wil, doet Ctrl+Z (§6.2).
- Bewaren gebeurt via de bestaande autosave. Er is geen knop "Opslaan" in de kaart: "Klaar" is geen opslaanknop, de wijzigingen staan er al.
- De documentweergave (overzicht en stap voor stap) blijft bestaan als tweede manier om alles te bewerken (B-17).
- Opmerkingen blijven gekoppeld: ze hangen aan `nodeId`, en bewerken of verplaatsen verandert geen enkele `id`.
- In alleen-lezen (`nieuwere-payload` of licentie `readonly`) opent er geen bewerkmodus en start er geen sleepbeweging. De store weigert de wijziging toch (`editBlocked`).

### 6.2 Wat telt als één undo-stap

De store heeft vandaag `update(recipe, key?)`: opeenvolgende updates met dezelfde `key` binnen `COALESCE_MS` (1500 ms) vormen één stap. Dat blijft.

| Handeling | Aantal stappen | Hoe |
|---|---|---|
| Eén sleepbeweging (indrukken, bewegen, loslaten) | 1 | Tijdens het slepen staat de positie alleen in de toestand van de component. Pas bij **loslaten** één `update`, **zonder** `key`. |
| Slepen afgebroken met Escape of een tweede vinger | 0 | Geen `update`. |
| Klik zonder beweging (minder dan de sleepdrempel) | 0 | Opent de bewerkmodus; geen positie-update. |
| Pijltjestoets of verplaatsknop op dezelfde kaart, herhaald binnen 1,5 s | 1 | `update` met `key` = `positie-<id>`. |
| "Automatisch schikken" | 1 | Eén `update` zonder `key`, die alle posities wist. Zonder posities doet de knop niets (en is ze `disabled`). |
| Typen in één veld | 1 per veld en venster | Bestaand gedrag (`title-<id>` enz.). |

Een positie die niet verandert (loslaten op dezelfde plek, een pijl tegen de grens), maakt **geen** undo-stap en geen geschiedenisregel.

### 6.3 Store-acties (deel 2 van #130)

In `apps/gezinsplan/src/positions.ts` (puur, getest zonder React):

```ts
export const POSITION_MIN = -5000
export const POSITION_MAX = 5000
export function normalizePosition(x: unknown, y: unknown): { x: number; y: number } | undefined
/** Zet de positie van het aspect `id` (genormaliseerd). Geeft false als er niets verandert of het aspect niet bestaat. */
export function setPositionIn(plan: FamilyPlan, id: string, x: number, y: number): boolean
/** Wist de positie van één aspect. Geeft false als het geen positie had. */
export function clearPositionIn(plan: FamilyPlan, id: string): boolean
/** Wist alle posities, op elk niveau. Geeft false als er geen enkele was. */
export function clearAllPositionsIn(plan: FamilyPlan): boolean
export const hasPositions: (plan: FamilyPlan) => boolean
```

In `usePlanStore` (teruggegeven naast `update`, `undo`, `redo`):

```ts
setPosition(id: string, x: number, y: number, opts?: { coalesce?: boolean }): void
clearPosition(id: string): void
clearAllPositions(): void
```

- Elke actie loopt via `update`, dus via `editBlocked`, de undo-geschiedenis (`HISTORY_LIMIT`), `noteEdit` (een vaste geschiedenisregel zonder inhoud) en de bestaande autosave.
- Een actie die niets zou veranderen, roept `update` **niet** aan (de actie controleert vooraf op de huidige toestand). Zo komen er geen lege undo-stappen en geen geschiedenisregel "bewerkt" bij alleen een klik.
- `coalesce: true` gebruikt de `key` `positie-<id>` (toetsenbord en verplaatsknoppen). Slepen gebruikt het niet.
- Geen enkele actie schrijft zelf naar opslag. Alleen de bestaande autosave bewaart, en die doet in de modus `shared` niets naar IndexedDB of `localStorage` (`storesFor`, #13).

### 6.4 Het kaartmenu

Het kaartmenu bundelt wat niet rechtstreeks in de kaart bewerkt wordt (§6.1) en de verplaatsknoppen (§7.1).

Het prototype van B-53 had geen apart kaartmenu. Deze spec voegt het toe, omdat de verplaatsknoppen (2.5.7) en de acties die niet in de kaart passen een vaste plek nodig hebben. Dat is een voorstel aan de PO *(B-54, punt 6)*.

**Plaats en zichtbaarheid** *(B-54)*
- Elke kaart heeft in haar kop een **menuknop** ("Kaartmenu voor «titel»", i18n), op elk toestel, in en buiten bewerkmodus. De kop is, van links naar rechts: **sleepgreep, titel, menuknop**, zoals in het prototype. De DOM-volgorde is dezelfde als de visuele (1.3.2). **Beslissing van de PO (2026-12-15):** de bediening staat *in* de kop van de kaart zelf, niet erboven. Een bediening boven de kaart viel bij een uitgezoomd overzicht over de tekst van de kaart erboven. De kop reserveert links ruimte voor de greep en rechts voor de menuknop, zodat de titel er nooit onder ligt; een lange titel loopt door op een tweede regel (getest met «Wonen en dagelijkse zorg», op een domeinkaart en een `SUB_W`-kaart). De bediening schaalt mee met de kaart en ligt dus nooit buiten haar; hoe ze bij een actieve kaart groter wordt, staat in §7.2.
- **Voorstel:** de menuknop is **altijd zichtbaar**. Waarom: op een smartphone is er geen greep (§8.3), dus de verplaatsknoppen in het menu zijn daar de enige manier om een kaart te verplaatsen. Wie met een tik werkt, kent geen hover, en een knop die pas na focus verschijnt, vindt hij niet. Zo is het alternatief voor slepen (2.5.7) met één tik te vinden, zonder kennis vooraf.
- **Alternatief voor de PO:** de menuknop alleen tonen bij hover, bij focus op de kaart of op iets erin, en in bewerkmodus. Het werkvlak blijft dan rustiger, zoals in het prototype. Het nadeel: op touch en op smartphone kost verplaatsen een extra stap (eerst tikken om de bewerkmodus te openen, dan pas verschijnt de knop), en de knop is minder vindbaar. Het alternatief haalt 2.5.7 alleen als de knop **zeker** zichtbaar wordt in bewerkmodus en bij focus, en niet alleen bij hover. Kiest de PO dit, dan blijft de rest van deze paragraaf ongewijzigd: de knop staat dan wel in de DOM en in de tabvolgorde, maar is visueel verborgen tot hover of focus. `display: none` en `visibility: hidden` mogen dan niet, want die halen hem uit de tabvolgorde.

**De knop**
- De menuknop is een `<button type="button">` met `aria-expanded="false"` of `"true"` en `aria-controls` = de `id` van het paneel. Geen `aria-haspopup`: het paneel is geen `role="menu"`.
- Hij is een eigen doel (§7.2) en ligt **naast** de sleepgreep, niet erop: een tik op de menuknop start nooit een sleepbeweging en opent nooit de bewerkmodus.
- Enter of Space op de menuknop, of een klik of tik, opent of sluit het paneel. Openen zet de focus **niet** in het paneel: ze blijft op de menuknop, en Tab gaat naar de eerste knop in het paneel (zoals bij elke openklapknop).

**Het paneel**
- Een gewoon knoppenpaneel (een openklapgebied, geen `role="menu"` met eigen pijltjesnavigatie). Het staat in de DOM **direct na** de menuknop, zodat Tab erin loopt. Dicht heeft het `hidden`; de knoppen erin zijn dan geen tabstop.
- Inhoud, in deze volgorde:
  1. **Verplaatsen**: de vier verplaatsknoppen (§7.1). Het paneel blijft open na een verplaatsing, zodat je meerdere stappen kunt zetten.
  2. Kleur, kolom toevoegen of verwijderen, subonderdeel toevoegen, volgorde (omhoog of omlaag in het plan), onderdeel verwijderen (§6.1).
- Er is hoogstens **één** paneel tegelijk open. Een ander paneel openen sluit het vorige.

**Sluiten** (de focus volgt §6.5)
- **Escape sluit het binnenste open onderdeel**, één laag per aanslag. Van binnen naar buiten: (1) een lopende sleepbeweging (afbreken, §6.2); (2) het kaartmenu; (3) de bewerkmodus. Een Escape die iets sloot, krijgt `preventDefault()` en `stopPropagation()`, zoals `components/Menu.tsx` vandaag doet, zodat geen dialoog of scherm eronder dezelfde Escape ook afhandelt. Dat geldt ook in een tekstveld en in de `RichText`-editor: staat het menu open terwijl de focus in een veld staat, dan sluit Escape eerst het menu.
- **Tab uit het paneel sluit het.** Het paneel sluit zodra de focus buiten de menuknop en het paneel samen belandt (`focusout` met een `relatedTarget` buiten beide). Shift+Tab van de eerste knop naar de eigen menuknop houdt het dus open. De focus blijft waar Tab ze heen bracht; ze springt niet terug.
- Een klik of tik buiten de menuknop en het paneel sluit het ook (zoals `components/Menu.tsx`).
- Een keuze die het paneel overbodig maakt (kleur, volgorde, verwijderen, subonderdeel toevoegen) sluit het. Verplaatsen niet.

**Overig**
- In alleen-lezen (§6.1) is de menuknop er niet. Op smartphone ontbreekt alleen de greep; de menuknop en het menu zijn er wel (§8.3).
- Het menu is UI-toestand: alleen in het geheugen van React (§10).

### 6.5 Focus bij openen, sluiten en verdwijnen (2.4.3, 3.2.2)

De focus valt **nooit** terug op `<body>` of bovenaan de pagina. Elke regel hieronder heeft een terugvalplek, zodat een toetsenbord- of schermlezergebruiker verder kan waar ze was.

| Moment | Focus gaat naar |
|---|---|
| Bewerkmodus openen met **Enter**, of met een klik of tik op de kaart buiten een tekstblok of kolom | Het **titelveld** van de kaart (op de naamkaart: het naamveld), cursor aan het einde. Het veld heeft een toegankelijke naam uit i18n ("Titel van het onderdeel"), zodat een schermlezer het aankondigt. |
| Bewerkmodus openen met een klik of tik **in** een tekstblok of kolom | Dat veld, op de aangeklikte plek. De gebruiker koos die plek zelf. |
| Sluiten met **Escape** of met **"Klaar"** | De kaart zelf (de tabstop van §7.1). |
| Klik of tik op een **andere kaart** terwijl een kaart in bewerkmodus is | De eerste kaart sluit (wijzigingen staan al in de store, §6.1). Daarna geldt voor de aangeklikte kaart **rij 1 of 2**: ze opent in bewerkmodus, met de focus op haar **titelveld** (of op het aangeklikte tekstblok of de aangeklikte kolom). Er is geen tussenstap waarin alleen de kaart gefocust is. |
| Klik of tik op de **menuknop** of de **sleepgreep** van een andere kaart | De eerste kaart sluit. De focus gaat naar die menuknop (het paneel opent), of na het loslaten naar de versleepte kaart. Geen bewerkmodus. |
| Sluiten met een klik of tik **buiten elke kaart** | Het aangeklikte element als dat focus kan krijgen (een knop in de werkbalk, "Automatisch schikken"). Anders (lege plek op het werkvlak) de kaart die net gesloten werd. |
| De focus verlaat de kaart met **Tab** of **Shift+Tab** | De bewerkmodus sluit; de focus gaat naar het volgende of vorige element in de tabvolgorde (§7.1). Er is geen focusval in de kaart. Shift+Tab van het titelveld naar de menuknop of de kaart van dezelfde kaart is geen verlaten: de bewerkmodus blijft open. |
| Kaartmenu sluiten met **Escape**, of met een keuze die de kaart laat staan (kleur, volgorde) | De menuknop van dezelfde kaart. Na volgorde blijft de kaart dezelfde, alleen haar plaats in de tabvolgorde verandert. |
| Kaartmenu sluit door **Tab** uit het paneel of een klik buiten | Waar Tab of de klik de focus bracht (§6.4). |
| Subonderdeel toevoegen | Het titelveld van het nieuwe subonderdeel, in bewerkmodus (zoals vandaag in `components/DomainEditor.tsx`). |
| Kaart **verwijderd** (via het kaartmenu of in de documentweergave) | De **volgende** kaart in de volgorde van het plan; is er geen, de **vorige**; is er geen, voor een subonderdeel de kaart van zijn **onderdeel**, anders de knop "Onderdeel toevoegen". Daarnaast komt de bestaande melding met "ongedaan maken" in het `aria-live`-gebied (§7.2); de focus gaat niet naar die melding, maar de knop "ongedaan maken" is met Tab bereikbaar zolang de melding staat. |
| Kaart verdwijnt door **undo**, **redo** of een samenvoeging terwijl ze gefocust of in bewerkmodus was | Dezelfde terugvalregel als bij verwijderen. |
| Kaart verschijnt opnieuw door **undo** van een verwijdering | Die kaart. |
| "Automatisch schikken" | Blijft op de knop. De kaarten verschuiven, de tabvolgorde niet (§7.1). |
| Plan wordt alleen-lezen terwijl een kaart in bewerkmodus is | De bewerkmodus sluit; de focus gaat naar de kaart. |

Een focuswissel gebeurt alleen als gevolg van een handeling van de gebruiker (Enter, tik, klik, Tab, verwijderen, undo). Focus krijgen alleen opent nooit de bewerkmodus en verplaatst nooit een kaart (3.2.1).

## 7. Toegankelijkheid (B-09, WCAG 2.2 AA)

### 7.1 Zonder slepen (2.5.7) en met het toetsenbord (2.1.1)

**Naam en rol van een kaart (4.1.2)**
- Elke kaart is één tabstop: een element met `tabindex="0"`, `role="group"`, `aria-roledescription` = "kaart" (i18n) en `aria-label` = de titel van het onderdeel (lege titel: de i18n-tekst voor "Naamloos onderdeel"). `aria-describedby` wijst naar één verborgen hulptekst over de toetsen (i18n, één element voor het hele werkvlak): "Pijltjes verplaatsen, Shift voor grotere stappen, Enter om te bewerken."
- De naamkaart is ook een tabstop, met dezelfde opbouw, maar zonder menuknop en zonder verplaatsen (zij is de oorsprong, §2.2).
- De sleepgreep is **geen** tabstop en heeft `aria-hidden="true"`: ze is alleen een aanwijzerdoel. Het toetsenbordalternatief is de kaart zelf (pijltjes) en het kaartmenu.

**Tabvolgorde (2.4.3, 1.3.2)**

Van boven naar onder in de DOM, en dus in de tabvolgorde:
1. De werkbalk met **"Automatisch schikken"** (bovenaan, B-53) en de zoomknoppen.
2. De naamkaart.
3. Per kaart, in de **volgorde van het plan** (onderdeel, dan zijn subonderdelen, dan het volgende onderdeel):
   1. de **kaart** (tabstop);
   2. de **menuknop** van die kaart (aparte tabstop, §6.4);
   3. als het menu open is: de knoppen van het paneel, met eerst de vier **verplaatsknoppen**;
   4. als de kaart in bewerkmodus is: het **titelveld**, de velden van de tekstblokken en kolommen in plan-volgorde, en **"Klaar"**.
4. De statusregel (onderaan, B-53) is geen tabstop; de knop "ongedaan maken" in een melding wel, zolang die staat (§6.5).

Een kaart die niet in bewerkmodus is en geen open menu heeft, kost dus **twee** tabstops: de kaart en haar menuknop. De verplaatsknoppen zijn geen eigen tabstops buiten het menu: ze bestaan alleen in het paneel. Zo blijft de tabvolgorde bij een plan van 12 onderdelen beperkt tot 24 stappen in plaats van 72.

**Waarom de plan-volgorde en niet de plaats op het werkvlak.** De DOM-volgorde en de tabvolgorde zijn altijd de volgorde van het plan, ook als de gebruiker kaarten versleept. De plan-volgorde is de betekenisvolle volgorde: dezelfde als in de documentweergave, de afdruk-leesvolgorde en de leesweergave (#88). Een versleepte plek is een visuele schikking van de gebruiker, geen nieuwe betekenis. De tabvolgorde mee laten verspringen bij elke verplaatsing zou de focus onvoorspelbaar maken (3.2.1) en een schermlezer telkens een andere volgorde geven. Wie de volgorde wil wijzigen, gebruikt "volgorde" in het kaartmenu; dat wijzigt het plan, en dus ook de tabvolgorde.

In de **automatische schikking** vallen beide volgordes samen: `computeLayout` plaatst de kaarten in plan-volgorde (afwisselend rechts en links van de naam, van boven naar onder). **"Automatisch schikken"** zet de visuele volgorde dus weer gelijk met de tabvolgorde.

We voegen **geen** `aria-describedby` met de positie toe als de visuele volgorde afwijkt. Waarom: coördinaten of "rechtsboven" zeggen een schermlezergebruiker niets over het plan, ze veranderen bij elke stap, en ze zouden bij elke kaart extra voorgelezen worden. 1.3.2 vraagt dat de betekenisvolle volgorde programmatorisch bepaald is; dat is ze, via de plan-volgorde. De zichtbare focusring (§7.2) en het in beeld scrollen tonen een ziende toetsenbordgebruiker waar de focus naartoe sprong.

**Toetsen op een gefocuste kaart (de kaart zelf heeft de focus, niet een veld of knop erin)**
- **Pijltjestoetsen**: verplaatsen met **10** eenheden; **Shift** + pijl: **50** eenheden. De handler reageert alleen als `event.target` de kaart zelf is, en dus nooit in een tekstveld, de editor of een knop in de kaart.
- Een pijl op de kaart krijgt **altijd** `preventDefault()`, ook als de kaart tegen de grens staat en niet beweegt, zodat de pagina of het werkvlak nooit meescrolt. Met Ctrl, Alt of Meta erbij doet de kaart niets en blijft het standaardgedrag van de browser.
- In alleen-lezen verplaatsen de pijltjes niets en krijgen ze geen `preventDefault()`: dan scrolt de pagina zoals gewoonlijk.
- **Enter** (`preventDefault()`): bewerkmodus openen, focus op het titelveld (§6.5). Is de kaart al in bewerkmodus, dan gaat de focus naar het titelveld.
- **Escape**: zie §6.4 (binnenste onderdeel eerst).
- Space doet op de kaart niets extra.

**In bewerkmodus** doen de pijltjestoetsen in een veld wat ze in een tekstveld altijd doen: ze verplaatsen **nooit** de kaart.

**Verplaatsknoppen**
- Links, rechts, omhoog, omlaag, elk een `<button>` met een toegankelijke naam uit i18n ("Naar links verplaatsen" enz.). Ze verplaatsen met 10 eenheden, met dezelfde samenvoeging tot één undo-stap.
- Ze staan **in het kaartmenu** (§6.4), op elk toestel, en nergens anders. Het menu opent met de menuknop in de kop van de kaart: één tik, één klik, of Tab naar de menuknop en Enter. Er is geen sleepbeweging nodig. Of de menuknop altijd zichtbaar is of alleen bij focus en hover, beslist de PO *(B-54, §6.4)*.
- Na een verplaatsing blijft de focus op de verplaatsknop, zodat je meerdere stappen kunt zetten.
- De menuknop werkt ook in bewerkmodus. Wie met een tik in bewerkmodus belandt (§8.2), vindt de verplaatsknoppen dus in hetzelfde menu.
- Er is geen aparte selectiestatus: "de kaart waarop je werkt" is de kaart waarvan het menu open is, of de gefocuste kaart voor de pijltjestoetsen.

**Bereik**
- Elke plek die met slepen bereikbaar is, is ook met toetsen en knoppen bereikbaar: de stap van 10 deelt de grenzen van ±5000. Wie fijner sleept, bereikt een tussenplek die met toetsen tot op 5 eenheden benaderd wordt. Dat volstaat voor 2.5.7, dat een alternatief vraagt, geen pixelgelijkheid.
- "Automatisch schikken" is een gewone knop, bereikbaar met het toetsenbord.

### 7.2 Doelgrootte (2.5.8), focus (2.4.7, 2.4.11) en meldingen (4.1.3)

**Tikdoelen.** Geldt voor de **sleepgreep** (§8.2), de **menuknop** (§6.4), de **verplaatsknoppen** (§7.1), de andere knoppen in het paneel en "Klaar". Voor de bediening in de kaartkop geldt de schaalregel hieronder (de kaart moet actief zijn):

| Situatie | Doel (het aanraakbare vlak) |
|---|---|
| Altijd (voor de bediening in de kaartkop: bij een actieve kaart), elk toestel, elke zoom | **Minstens 24 × 24 CSS-pixels** (WCAG 2.5.8, harde eis). |
| `@media (pointer: coarse)` (touch: tablet en smartphone) | **44 × 44 CSS-pixels** als doel. Sluit aan bij het bestaande blok `@media (pointer: coarse), (max-width: 600px)` in `app.css`, dat `.icon-btn` en `.btn` al 44 px geeft. |

- Het aanraakbare vlak mag groter zijn dan het zichtbare pictogram (opvulling of een `::before` met negatieve inset). Zo blijft de kop van de kaart rustig: de zes stippen van de greep mogen klein ogen, het vlak eromheen niet.
- Twee doelen **overlappen nooit**. Vooral de greep en de menuknop naast elkaar: elk heeft zijn eigen vlak, zodat een tik op de ene nooit de andere raakt.
- **Schaal en keuze voor 2.5.8 (PO, 2026-12-15, uitgewerkt in #131).** De bediening zit in de kop van de kaart (§6.4) en schaalt mee met de kaart: ze ligt nooit buiten haar kaart. Bij de standaardinpassing is het blad ongeveer 0,4 keer zo groot als op ware grootte, dus een doel van 24 kaart-px is dan zo'n 9 CSS-px op het scherm. De standaardinpassing haalt de 24 px dus **niet**, en daarom geldt keuze **(a)**: zolang een kaart *actief* is (hover, focus op de kaart of iets erin, de geselecteerde kaart, of tijdens het slepen) krijgt **alleen de bediening van die kaart** de schaal van het blad terug (`transform: scale(max(1, --pv-inv * --pv-k))`, vanuit de linker- en rechterbovenhoek van de kaart). Het doel is dan minstens **24 CSS-px**, en **44** bij `@media (pointer: coarse)`. Zodra de kaart niet meer actief is, wordt de bediening weer klein. Een open kaartmenu houdt de focus in de kaart, dus ook de knoppen in het paneel zijn dan vergroot. Een ingezoomd werkvlak (schaal boven 1) maakt de doelen vanzelf groter dan 24.
  - **Waarom (a) en niet (b).** (b), de uitzondering "equivalent" (het toetsenbord en het kaartmenu van de gefocuste kaart), is zwak: het kaartmenu is een knop in de kaart en dus bij de inpassing even klein, en het toetsenbord is geen "ander besturingselement op de pagina". Met (a) haalt het doel zelf de 24 px op het moment dat iemand het wil gebruiken. (a) is ook weinig code: één CSS-regel op `:hover`, `:focus-within`, `.pv-active` en `.pv-dragging`, zonder tweede laag in de DOM, zonder dubbele tabstops en zonder positiebepaling in JS. Het toetsenbord (pijltjes, §7.1) blijft daarnaast het volledige alternatief.
  - **2.5.8 voor de niet-gefocuste kaart: voldaan via de uitzondering "equivalent".** Op een niet-actieve kaart zijn greep, menuknop en verplaatsknoppen bij de standaardinpassing kleiner dan 24 CSS-px. Dat is bewust en voldoet aan 2.5.8 via de uitzondering "Equivalent": de **kaart zelf** is een groot tikdoel (een kaart van 300 kaart-px breed is ook bij de standaardinpassing ruim groter dan 24 CSS-px) dat hetzelfde doel bereikt: een tik of klik op de kaart opent de bewerkmodus en geeft de kaart focus, waarna de knoppen van die kaart minstens **24 CSS-px** zijn (**44** bij `@media (pointer: coarse)`, zie hierboven). De functie (menu openen, verplaatsen, bewerken) is dus altijd bereikbaar via een doel dat aan de eis voldoet, in één tik. Dit vult de afweging "waarom (a) en niet (b)" aan: (a) blijft het mechanisme dat de knoppen vergroot; de equivalentie is het argument waarom de kleine toestand zonder focus geen schending is. De e2e-test meet dit vóór en na de focus (`e2e/afdruk-touch.spec.ts`): vóór de focus kleiner dan 24 px (de premisse), na de focus minstens 24 px, en 44 px met `hasTouch`.
  - **Wat (a) kost.** De vergrote bediening kan over de eigen titel en over naburige kaarten liggen, maar alleen voor die ene actieve kaart en alleen zolang ze actief is; de kaart staat dan bovenaan (z-index 5). De toegankelijke naam is de `aria-label` van de kaart en verandert niet. Een nakomeling van de kaart houdt de kaart actief, dus de aanwijzer op de vergrote bediening laat haar niet terugkrimpen. Op touch geeft een tik de kaart focus en vergroot de bediening; de kaart zelf is al aantikbaar en versleepbaar. Safari geeft een knop bij tikken geen focus; daar moet `:hover` na een tik het overnemen. Dit is niet in WebKit gemeten.
- In de kop liggen greep en menuknop elk op hun eigen vlak en overlappen nooit elkaar, de titel of een andere kaart; de e2e-test (`e2e/verplaatsen.spec.ts`) controleert dat bij de inpassing, bij een kleiner venster en ingezoomd, met «Wonen en dagelijkse zorg» als titel, en controleert de 24 px bij focus en hover.
- Lukt 44 niet zonder dat de kop van een kaart te vol wordt, dan blijft 24 de ondergrens. 44 is een doel, geen WCAG-AA-eis. Op een smartphone hebben onderdeelkaarten geen bediening (te klein; de leesweergave is het alternatief).
- De focus is zichtbaar volgens de focus-token van `@binnenzak/ui`. Op het **witte blad in donker thema** krijgt de focusring een tweede, contrasterende rand, zodat het contrast tegen wit én tegen de donkere omgeving minstens 3:1 is (1.4.11).
- Een gefocuste kaart wordt in beeld gescrold als ze onder de werkbalk of buiten het zichtbare deel zou vallen (2.4.11), en staat tijdelijk bovenaan (§2.5).
- Na een verplaatsing (slepen, toetsen of knoppen), na "Automatisch schikken" en na het afbreken van een sleepbeweging komt er een korte melding in de **statusregel onderaan** het werkvlak (B-53). Die regel is het `role="status"`-gebied (`aria-live="polite"`), geen tabstop. Bv. "«School» verplaatst. De plaats wordt in het plan bewaard." of "De mindmap is opnieuw geschikt.". Geen coördinaten, wel de titel (die staat lokaal in de browser). Bij herhaalde pijltjesaanslagen hoogstens één melding per samengevoegde stap.
- **Privacy:** de melding mag de titel noemen, maar komt **nooit** in een log, een foutmelding of het diagnoserapport (ADR-0001, B-16).

### 7.3 Andere criteria

- Kleur is nooit de enige drager van betekenis (1.4.1): de bovenrand van een kaart is versiering, de titel staat er altijd.
- Teksten via i18n (`nl-BE.json`), ook de rolbeschrijving en de meldingen (B-07).
- De leesweergave (#88) blijft het tekstalternatief van de mindmap.
- Een axe-check in CI op het werkvlak, in licht en donker thema (#131, #133).

## 8. Toestellen (B-06)

### 8.1 Muis en pen

- Pointer Events. Een sleepbeweging start pas na een drempel van **4 CSS-pixels**; daaronder is het een klik (bewerken).
- De hele kaart is sleepbaar, behalve de velden en "Klaar" in bewerkmodus, de menuknop en het paneel van het kaartmenu.

### 8.2 Touch op tablet (iPad, Safari)

- Eén vinger op de **sleepgreep** (in de kop van de kaart) versleept de kaart. De greep heeft `touch-action: none`.
- Eén vinger elders op het werkvlak of op een kaart scrolt, zoals nu. Twee vingers zoomen (de bestaande pinch-zoom in `PlanPreview.tsx`).
- Komt er tijdens het slepen een tweede vinger bij, dan breekt het slepen af (de kaart gaat terug, geen undo-stap) en neemt de pinch-zoom over.
- Een tik op de kaart (niet op de greep en niet op de menuknop) opent de bewerkmodus, met de focus volgens §6.5. De menuknop staat naast de greep; wie niet kan slepen, verplaatst de kaart via het kaartmenu (§6.4, §7.1). Greep en menuknop zijn hier 44 × 44 als doel (§7.2). Het schermtoetsenbord mag de kaart in bewerkmodus niet bedekken: de app scrolt de kaart in beeld (`visualViewport`).

Waarom een greep op touch en niet de hele kaart: anders kan wie scrolt, per ongeluk een kaart verslepen. Lang indrukken is een alternatief, maar botst op iOS met het tekstselectiemenu.

### 8.3 Smartphone (vanaf 360 px) *(B-54)*

- **Geen slepen op een smartphone** (`useIsPhone`, `max-width: 600px`): de greep is er niet. Het scherm is te klein om nauwkeurig te slepen naast scrollen en pinch-zoom, en B-06 legt op smartphone de nadruk op lezen en kleine aanvullingen.
- Wel: **bewerken in de bubble** en **verplaatsen met de verplaatsknoppen** in het kaartmenu (§6.4), via de menuknop in de kop van elke kaart. Omdat de greep hier ontbreekt, is het kaartmenu op een smartphone de **enige** manier om een kaart te verplaatsen. Daarom stelt B-54 voor dat de menuknop altijd zichtbaar is.
- De posities van een plan dat op een laptop geschikt werd, worden op de smartphone gewoon getoond.

## 9. Afdruk en export

- Afdrukvoorbeeld, afdruk, PNG en SVG (`html-to-image`) gebruiken **dezelfde indeling** als het werkvlak (§2.4 tot §2.6): eigen posities waar ze er zijn, de automatische schikking elders. Er is één functie voor de indeling; het werkvlak tekent er stippen en de bladrand rond, het blad niet (B-53).
- Het blad past altijd op de pagina (§2.6), bij A4 en A3, staand en liggend. De pixelgrootte van de PNG hangt af van het papier, niet van de posities, zoals vandaag.
- Bedieningselementen (greep, verplaatsknoppen, focusring) staan **niet** in de afdruk en de export.
- De dossierwaardige PDF van #28 gebruikt dezelfde indeling. Dat komt als comment in #28.

## 10. Gedeeld toestel (ADR-0007, B-01)

- Posities zitten **alleen in het plan**. Er is geen aparte layout-cache.
- UI-toestand (gefocuste kaart, open kaartmenu, bewerkmodus, zoom, de laatste stand van een sleepbeweging) bestaat alleen in het geheugen van React. Ze komt **nooit** in `localStorage`, `sessionStorage`, IndexedDB of Cache Storage, in geen enkele modus.
- In de modus `shared` bewaart de autosave niets (bestaand gedrag, #13). Een test bewijst dat de nieuwe store-acties daar niets aan veranderen.

### Risico's die de PO kent

- Een kaart ver weg slepen maakt de afdruk kleiner (§2.6). Remedie: "Automatisch schikken". Een waarschuwing als de schaal te klein wordt, valt buiten deze spec.
- Elk bestaand `.binnenzak`-bestand opent na de update één keer als gemigreerd en ongekoppeld (§3.4).
- Een collega met een oudere, nog openstaande versie van de app ziet een v3-plan alleen-lezen tot hij herlaadt.

## 11. Bewust niet in deze spec

- Formaat wijzigen (`width`, `height`): blijft bewaard maar ongebruikt, tenzij de PO het vraagt.
- Botsingscontrole of "kaarten duwen elkaar weg".
- Uitlijnen op een raster, meerdere kaarten tegelijk selecteren of verslepen, de naamkaart verplaatsen.
- Diepere niveaus dan één niveau subonderdelen: hun posities blijven bewaard en worden genormaliseerd, maar niet getoond (zoals `bestandsformaat.md` §3.1).
- Het samenvoegscherm zelf (#23) en de PDF zelf (#28).

## 12. Formaten: fixtures

### 12.1 Nieuwe en gewijzigde fixtures (deel 2 van #130)

Altijd met fictieve gegevens.

| Fixture | Inhoud | Verwachting |
|---|---|---|
| `geldig/plan-v3.binnenzak` | Het plan "Sam" in versie 3, met posities op een onderdeel (`x: 420, y: -180`), een subonderdeel (`x: 34, y: 96`), een positie op de grens (`x: -5000, y: 5000`) en een onderdeel zonder positie | Schema v3 geldig; round-trip byte-gelijk |
| `geldig/plan-v3-zonder-posities.binnenzak` | Versie 3 zonder een enkele positie | Round-trip byte-gelijk; geen `x`/`y` na opslaan |
| `geldig/onbekende-velden-v3.binnenzak` | Zoals `onbekende-velden.binnenzak`, in versie 3, met een positie | Onbekende velden blijven, ook na een verplaatsing |
| `oud/plan-v2-oude-posities.binnenzak` | Versie 2 met oude `x`/`y` (stelsel van de vroegere app, bv. `x: 812.5, y: 377`) op onderdeel en subonderdeel, plus `width`, `height` en een onbekend veld | `migrate(2)` → geldige v3 zonder `x`/`y`, met `width`, `height` en het onbekende veld |
| `ongeldig/positie-buiten-grenzen.binnenzak` | v3, `x: 99999, y: -7000.4` | Schema ongeldig; de lezer opent het wel, met `x: 5000, y: -5000` |
| `ongeldig/positie-string.binnenzak` | v3, `x: "12", y: 30` | Schema ongeldig; de lezer opent het zonder positie |
| `ongeldig/positie-half.binnenzak` | v3, alleen `x: 10` | Schema ongeldig; de lezer opent het zonder positie |
| `ongeldig/positie-null.binnenzak` | v3, `x: null, y: null` | Schema ongeldig; de lezer opent het zonder positie |
| `ongeldig/positie-decimaal.binnenzak` | v3, `x: 10.6, y: -0.4` | Schema ongeldig (geen integer); de lezer opent het met `x: 11, y: 0` |

De bestaande v2-fixtures (`geldig/plan-v2.binnenzak` enz.) blijven ongewijzigd en geldig tegen het v2-schema. Ze zijn vanaf nu ook migratiefixtures: `migrate(2, ...)` moet er een geldige v3 van maken. De fixture `toekomst/schema-99.binnenzak` blijft ongewijzigd.

Zoals bij `history-201.binnenzak` geldt voor de `ongeldig/positie-*`-fixtures: het schema faalt (Ajv en `isValidPayloadV3` zijn het eens), maar de lezer opent ze na normalisatie. Zo zegt een bestand van een ander hulpmiddel met een rare positie nooit "beschadigd".

## 13. Foutgevallen

| Geval | Gedrag | Melding |
|---|---|---|
| Positie ongeldig, half, `null`, buiten de grenzen of met decimalen | Normaliseren (§2.3), bestand opent | Geen |
| Positie op een aspect waarvan de `id` dubbel was | De normalisatie geeft het tweede aspect een nieuwe id; de positie blijft bij het aspect waarop ze stond | Geen |
| `schemaVersion` 3 in een app die versie 2 kent | Alleen-lezen | Bestaande tekst `nieuwere-payload` |
| `schemaVersion` > 3 | Alleen-lezen; posities op een kopie genormaliseerd om te tonen; nooit teruggeschreven | Bestaande tekst `nieuwere-payload` |
| Store-actie op een onbekende `id` | Niets, geen undo-stap | Geen |
| Store-actie in alleen-lezen of tijdens het laden | Niets (`editBlocked`) | Geen |
| Store-actie met `NaN` of `Infinity` | Genormaliseerd; geeft dat "geen positie" en had het aspect er geen, dan niets | Geen |

Fouten en logs bevatten nooit een positie, een titel of een `id` (`bestandsformaat.md` §7). Een positie is geen persoonsgegeven, maar de regel "nooit veldwaarden in een log" blijft eenvoudig als er geen uitzonderingen zijn.

## 14. Beveiligingsoverwegingen

1. **Elk bestand is onbetrouwbare invoer.** Posities gaan door `normalizePosition` voordat ze in een stijl (`left`, `top`) belanden. React zet ze als getal via het CSSOM. Dat valt niet onder `style-src` en kan geen CSS-injectie geven, want het is altijd een getal.
2. **Beschikbaarheid.** De grenzen van ±5000 begrenzen de grootte van het blad. De PNG-export schaalt naar het papier, niet naar het blad, dus een vervalste positie kan het geheugen niet laten ontploffen.
3. **Prototype-vervuiling.** Posities worden gelezen met `hasOwn` en via objectspreiding gekopieerd (`bestandsformaat.md` §8.4). Een `__proto__`-sleutel in een aspect wordt geen positie.
4. **Versleuteling.** Posities zitten in de payload en zijn dus versleuteld in een versleuteld bestand en in het lokale record (§4). Geen eigen cryptografie: er verandert niets aan `fileCrypto.ts` of `recordCrypto.ts`.
5. **Metadata.** Er komt niets in de leesbare envelop (ADR-0012, ADR-0016) en niets in de lijst met recente documenten (B-30).
6. **Geen netwerk.** Geen nieuwe dependency, geen nieuw domein. De CSP blijft ongewijzigd.
7. **Logs en diagnose.** Geen positie, titel of `aria-live`-tekst in een log of diagnoserapport (B-16).
8. **Gedeeld toestel.** Geen UI-toestand in blijvende opslag (§10).

## 15. Testgevallen

### 15.1 Kern (deel 2 van #130), Vitest

1. **Ajv en de runtime zijn het eens:** voor elke fixture geeft `isValidPayloadV3` (versie 3), `isValidPayloadV2` (versie 2) en Ajv hetzelfde oordeel, plus voor gemuteerde payloads: `x` als string, `x` zonder `y`, `x: 5001`, `x: -5001`, `x: 1.5`, `x: null`, positie op een subonderdeel, positie op een derde niveau.
2. **Migratie 2 → 3:** `oud/plan-v2-oude-posities.binnenzak` en elke v2-fixture in `geldig/` worden een geldige v3; geen `x`/`y` meer op welk niveau ook; `width`, `height`, onbekende velden en de volgorde blijven; de invoer verandert niet (puur); `migrate(3, p)` geeft `p` terug (idempotent).
3. **Keten 1 → 3:** elke fixture in `oud/` met versie 1 en elke fixture in `import/` geeft een geldige v3 zonder oude `x`/`y`.
4. **Round-trip:** `geldig/plan-v3.binnenzak` en `geldig/plan-v3-zonder-posities.binnenzak` openen en meteen bewaren geeft byte-gelijke tekst.
5. **Opslaan en heropenen:** een plan met posities → `serializePlan` → `openText` → dezelfde posities; idem via de store (autosave in een `MemoryStore` en opnieuw laden), via "Bewaren als bestand" en daarna "Openen", en via een versleutelde export (`encryptPlanText` → `openEncryptedText`).
6. **Plan zonder posities blijft zonder:** een v2-plan zonder `x`/`y` openen, een tekst wijzigen en bewaren: geen enkel aspect in de payload heeft `x` of `y`; buiten `schemaVersion` en de bewerkte tekst is de payload gelijk.
7. **Hogere versie:** `toekomst/schema-99.binnenzak` opent alleen-lezen, de payload is ongewijzigd en de store schrijft niets (bestaande test, blijft groen). Een v3-bestand in een app met `CURRENT_SCHEMA_VERSION = 2` (gesimuleerd via `runMigrations`) geeft `nieuwere-payload`.
8. **Normalisatie per geval** (`normalizePosition` en via `openText`): `NaN`, `Infinity`, `-Infinity`, `"12"`, `true`, `{}`, `[]`, `null`, half paar, `5001` → `5000`, `-99999` → `-5000`, `10.6` → `11`, `-0.4` → `0`, `-0` → `0`. Elk geval een eigen test.
9. **Versleuteld:** een plan met `x: 4321, y: -1234` → `encryptPlanText`: de tekst bevat `"x": 4321`, `"x":4321`, `"y": -1234` en `"y":-1234` niet; na ontsleutelen staan de posities er terug. Idem voor het lokale record (`EncryptedStore`): de bewaarde bytes bevatten die patronen niet.
10. **Store-acties:** `setPosition` zet een positie (genormaliseerd), `clearPosition` wist er één, `clearAllPositions` wist ze op elk niveau. Na elke actie draait één `undo` precies die actie terug en zet één `redo` ze terug.
11. **Samenvoegen in de undo:** drie `setPosition(id, …, { coalesce: true })` binnen 1,5 s zijn één undo-stap; zonder `coalesce` zijn het er drie; na meer dan 1,5 s (nep-klok) zijn het er twee.
12. **Geen lege stappen:** `setPosition` naar dezelfde waarde, `clearPosition` zonder positie, `clearAllPositions` zonder posities en een onbekende `id`: `past` blijft even lang, `history` krijgt geen regel.
13. **Alleen-lezen:** in een plan met `readOnly` en met `licenseReadOnly` doen de drie acties niets.
14. **Gedeeld toestel:** in de modus `shared` (`storesFor` met een `shared`-beleid) en met gespioneerde `localStorage.setItem`, `sessionStorage.setItem` en `indexedDB.open`: na `setPosition`, `clearPosition`, `clearAllPositions`, `undo` en `redo` is niets daarvan aangeroepen.
15. **Geen inhoud in fouten:** de bestaande test §11.8 van `bestandsformaat.md` met een markeertekst krijgt een variant met de markering in een positieveld (`x: "markeer-4c1d"`): het bestand opent en niets in log of fout bevat de markering.

### 15.2 Voor de volgende issues (ter info)

- #131: slepen bij zoom 50 %, 100 % en maximaal komt onder de aanwijzer uit (unit test op de omrekening); Escape breekt af zonder undo-stap; een tweede vinger breekt af; e2e op WebKit met touch-emulatie zonder dat de pagina meescrolt; pijltjestoetsen en verplaatsknoppen; de verplaatsknoppen zijn bereikbaar via de menuknop met één tik (touch-emulatie), één klik en met het toetsenbord, zonder hover of voorafgaande focus (§6.4); `aria-live`-melding; "Automatisch schikken" en Ctrl+Z. Toetsenbord (§7.1): een pijl op de gefocuste kaart roept `preventDefault()` aan (ook tegen de grens) en `window.scrollY` en de scrollpositie van het werkvlak blijven gelijk; een pijl in een veld of op een knop in de kaart verplaatst niets; in alleen-lezen geen `preventDefault()`. Tabvolgorde: Tab vanaf "Automatisch schikken" loopt naamkaart, kaart 1, menuknop 1, kaart 2, menuknop 2 … in plan-volgorde, ook nadat kaart 2 boven kaart 1 versleept is; na "Automatisch schikken" is de visuele volgorde weer de plan-volgorde. Doelgrootte (§7.2): `getBoundingClientRect` van greep, menuknop en verplaatsknoppen is minstens 24 × 24 bij de kleinste zoom, en 44 × 44 met `pointer: coarse` (Playwright met `hasTouch`); greep en menuknop overlappen niet.
- #132: Enter en klik openen de bewerkmodus met de focus op het titelveld (of op het aangeklikte veld), Escape zet de focus terug op de kaart, een klik buiten de kaart volgt §6.5, Tab uit de kaart sluit de bewerkmodus; na verwijderen staat de focus op de volgende, vorige of bovenliggende kaart en nooit op `<body>`; idem na undo en redo (§6.5); pijltjes in een tekstveld verplaatsen de kaart niet, opmerkingen blijven aan hun `nodeId`. Klik op een andere kaart tijdens bewerken: de eerste sluit, de tweede opent met de focus op haar titelveld (§6.5). "Klaar" en Escape zetten de focus op de kaart; de getypte tekst staat in de store en één Ctrl+Z draait ze terug. Tabvolgorde in bewerkmodus: kaart, menuknop, titelveld, tekstblokken, kolommen, "Klaar", volgende kaart. Kaartmenu (§6.4): de menuknop heeft `aria-expanded` dat meewisselt en `aria-controls` naar een bestaand paneel-`id`; dicht paneel heeft `hidden`; Escape met open menu in bewerkmodus sluit eerst alleen het menu (focus op de menuknop, bewerkmodus blijft), een tweede Escape sluit de bewerkmodus; Tab van de laatste paneelknop sluit het menu, Shift+Tab van de eerste naar de menuknop niet; een Escape die iets sloot, bereikt `App.tsx` niet (`defaultPrevented`).
- #133: afdruk en PNG/SVG volgen de posities en passen op A4 en A3, staand en liggend; geen greep of knoppen in de export; op 360 px geen greep, wel verplaatsknoppen.
- Epic: e2e (Chromium en WebKit) die versleept, bewerkt, bewaart, exporteert en heropent.

## 16. Open vragen en wat we niet weten

- **De PO bevestigt B-54**: versie 3 in plaats van een nieuw veld binnen versie 2 (§3.1), geen slepen op smartphone (§8.3), en het kaartmenu met een altijd zichtbare menuknop, of het alternatief: de knop alleen bij focus, hover en in bewerkmodus (§6.4).
- Hoeveel bestaande plannen oude `x`/`y` bevatten, weten we niet: er is geen telemetrie (ADR-0001), en dat is goed zo. De migratie gaat uit van "mogelijk veel".
- Het canvas van B-53 kon de architect niet openen. Details als de plaats van de sleepgreep, de vorm van de verplaatsknoppen en of "Automatisch schikken" een bevestiging vraagt, komen uit het design (#129) en horen in #131. Deze spec legt alleen vast wat het formaat en de toegankelijkheid vragen. Het kaartmenu zat niet in het prototype (§6.4); hoe het er visueel uitziet (pictogram, plaats van het paneel naast of onder de kaart), is nog niet ontworpen.
- Of `role="group"` met `aria-roledescription` op een focusbaar element in NVDA, JAWS en VoiceOver goed klinkt, is niet getest. Klinkt het slecht, dan mag #131 de rolbeschrijving weglaten; de rest van §7.1 blijft. De handmatige schermlezertest staat in #131 of als open punt in #29.
- De stapgroottes (10 en 50) en de grens ±5000 zijn voorstellen, afgeleid uit de constanten van `computeLayout` (kaartbreedte 300, minimale bladbreedte 1000). Ze zijn nog niet nagemeten op echte of grote plannen; #131 meet de automatische schikking van het voorbeeldplan na en past de grens aan als die te krap blijkt.

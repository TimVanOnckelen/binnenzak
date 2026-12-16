# Spec: weergaven van een plan (boom, tabel, kaarten en levenswiel)

- **Status:** Aanvaard door de PO (2026-12-16, comment "ok" op PR #163). Keuzes in B-55 en B-56.
- **Gebruikt door:** de kern (#157 deel 2: `apps/gezinsplan/src/views/model.ts`), de weergavekeuze en het bewaren (#158), Boom en Tabel (#159), Kaarten en Levenswiel (#160), afdruk, beeldexport en toegankelijkheid (#161). Epic: #162.
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [ADR-0017](../adr/0017-service-worker-met-eigen-smalle-csp.md); B-02, B-06, B-07, B-09, B-15, B-17, B-18, B-53, B-54. Bij twijfel wint een aanvaarde ADR. Deze spec past geen ADR aan.

De woorden **moet**, **mag** en **mag niet** zijn normatief.

## 0. Samenvatting

- Vier nieuwe weergaven naast de mindmap: **Boom**, **Tabel**, **Kaarten** en **Levenswiel**. Ze zijn **alleen-lezen** en tonen **alleen wat het plan bevat** (B-18: vrije structuur). Ze verzinnen geen labels, geen doelen en geen tekst; vaste teksten (koppen, meldingen) komen uit i18n (B-07).
- Eén gedeelde, pure afleiding (`views/model.ts`) zet een `FamilyPlan` om in een weergavemodel. Elke weergave leest alleen dat model.
- **Het formaat verandert niet.** Er komt geen veld bij in de payload en geen nieuwe `schemaVersion` (ADR-0003). Het 'label' van een tekstblok is een **conventie in de rich text** (`<strong>Situatie:</strong> …`), geen veld. Waar de gekozen weergave bewaard wordt, beslist #156 (§10).
- **Label:** een tekstblok heeft een label als het begint met een vet stuk dat eindigt op `:` (§2). Labels vergelijken we zonder hoofdletters, omringende spaties en dubbelpunt.
- **Doel:** het eerste tekstblok of de eerste kolom met het label 'Doel' of 'Doelen'. Is er geen, dan is er **geen doel** en toont het levenswiel alleen de titel. Nooit een gegokt blok (§5.1).
- Geen nieuwe dependency, geen nieuw domein, geen netwerkverkeer, geen wijziging aan de CSP of de service worker (ADR-0001, ADR-0017).

## 1. Begrippen

| Woord | Betekenis |
|---|---|
| Onderdeel | Een `LifeAspect` in `plan.aspects[]` (hoofdonderdeel). |
| Subonderdeel | Een `LifeAspect` in `aspect.subAspects[]`. De app toont één niveau; diepere niveaus blijven bewaard maar worden niet getoond (`bestandsformaat.md` §3.1). |
| Tekstblok | Een `Detail`: rich text in `content`, eventueel met kolommen. |
| Kolom (in het plan) | Een `DetailSection` van een tekstblok: `title` (platte tekst) en `content` (rich text). Niet te verwarren met een tabelkolom. |
| Blok | Eén eenheid in het weergavemodel: een tekstblok **of** een kolom van een tekstblok (§2.4). |
| Label | Het korte opschrift van een blok, als platte tekst, zonder dubbelpunt (§2). Een blok heeft een label of niet. |
| Sleutel | De vergelijkingsvorm van een label (§2.3). Twee blokken met dezelfde sleutel horen in dezelfde tabelkolom. |
| Rest | De gesaneerde HTML van een tekstblok zonder het label (§2.2). |
| Doel | Per onderdeel de rest van het eerste blok met sleutel `doel` of `doelen` (§5.1). |

## 2. Labels uit tekstblokken

### 2.1 Wanneer heeft een tekstblok een label

De afleiding werkt **altijd op gesaneerde HTML**: eerst `sanitizeHtml` uit `sanitize.ts`, dan pas lezen. Een tekstblok heeft een label als, in de gesaneerde HTML:

1. het **eerste betekenisvolle knooppunt** een `<strong>` of `<b>` is. Betekenisvol: geen commentaar en geen tekst die alleen witruimte is. Is het eerste element een `<p>`, dan kijken we één keer in die `<p>` (tiptap schrijft `<p><strong>Doel:</strong> …</p>`); dieper niet;
2. de tekst van dat vette stuk (`textContent`), zonder omringende witruimte, **eindigt op `:`**, **of** het vette stuk wordt meteen (na eventuele witruimte) gevolgd door een tekstknooppunt dat met `:` begint (`<strong>Doel</strong>: …`). Die tweede vorm ontstaat vaak als iemand alleen het woord vet zet. *(Voorstel aan de PO.)*
3. het label na §2.3 **niet leeg** is en **hoogstens 60 tekens** telt. Een lange vette eerste zin die toevallig op `:` eindigt, wordt zo geen tabelkolom. *(Voorstel aan de PO.)*

In alle andere gevallen heeft het tekstblok **geen label**. Voorbeelden zonder label: vette tekst niet aan het begin, `<strong>Belangrijk</strong> tekst` (geen dubbelpunt), een tekstblok dat begint met een lijst, tabel of afbeelding, `<em>Doel:</em>` (cursief is geen vet), `<h2>Doel:</h2>`.

### 2.2 Label en rest

- **Label (weergave):** de tekst van het vette stuk, met witruimte samengevouwen tot één spatie, zonder omringende spaties en zonder het afsluitende `:` (en eventuele spaties ervoor). Het label is **platte tekst**: een string, nooit HTML. Opmaak binnen het vette stuk (bv. `<strong><em>Doel:</em></strong>`) verdwijnt.
- **Rest:** de gesaneerde HTML zonder het vette stuk, zonder een direct volgend `:` (vorm 2 van §2.1) en zonder de witruimte aan het begin. Wordt de eerste `<p>` daardoor leeg, dan valt ze weg. De rest blijft rich text: lijsten, tabellen en afbeeldingen blijven staan.
- Een tekstblok zonder label heeft als rest zijn volledige gesaneerde HTML.

### 2.3 Labels vergelijken (sleutel)

De sleutel van een label is:

1. Unicode-normalisatie NFC;
2. elke witruimte (ook de harde spatie U+00A0) wordt een spatie, opeenvolgende spaties worden één spatie, omringende spaties vallen weg;
3. een afsluitend `:` (met spaties ervoor) valt weg;
4. kleine letters met `toLowerCase()` (taalonafhankelijk; geen locale-afhankelijke regels).

Zo hebben `Doel:`, `doel :`, ` DOEL:` en `Doel` dezelfde sleutel `doel`. `Doelen` en `Doel` zijn **verschillende** sleutels (dus verschillende tabelkolommen); alleen §5.1 behandelt ze samen. Accenten blijven (`Résumé` ≠ `Resume`).

De **weergave** van een tabelkolom is het label van het **eerste** blok met die sleutel, in de volgorde van §3.2. Latere schrijfwijzen (`DOEL`) veranderen de kop niet.

### 2.4 Kolommen (`DetailSection`) tellen mee als blok

Een kolom van een tekstblok is een **eigen blok**, meteen na het tekstblok waartoe ze hoort, in de volgorde van `sections[]`.

- **Label:** `section.title`, platte tekst, met dezelfde regels als §2.2 en §2.3 (witruimte samenvouwen, afsluitend `:` weg, hoogstens 60 tekens). De titel hoeft **niet** op `:` te eindigen: een kolomtitel is al een opschrift. Een lege titel (of langer dan 60 tekens) geeft een blok **zonder label**.
- **Rest:** de gesaneerde `section.content`. We zoeken daarin **geen** tweede label.

Waarom een eigen blok: in de mindmap staat een kolom als een eigen vak met een eigen kop naast het tekstblok. Haar inhoud in de cel van het tekstblok steken, zou haar titel verbergen.

### 2.5 Lege blokken

- Een tekstblok waarvan de content leeg is (`isEmptyHtml`), telt niet als blok. Zijn kolommen tellen wel, elk volgens §2.4.
- Een kolom met lege titel en lege content telt niet.
- Een blok met een label en een lege rest (`<strong>Doel:</strong>`) telt **wel**: het label staat in het plan, dus de tabelkolom bestaat. De cel toont dan het label niet opnieuw en blijft leeg.

### 2.6 Blokken zonder label

Een blok zonder label krijgt **nooit** een verzonnen of geraden label. In de tabel komt het in één vaste kolom **'Andere notities'** (i18n-sleutel `weergaven.andereNotities`), altijd als **laatste** tabelkolom, en alleen als minstens één onderdeel zo'n blok heeft. In de kaarten en de boom staat het gewoon op zijn plaats in het onderdeel.

## 3. Gedeelde afleiding

### 3.1 Wat elke weergave gebruikt, en wat niet

| Uit het plan | Gebruikt | Opmerking |
|---|---|---|
| `familyMember.name` | ja | Omringende spaties weg. Leeg: de weergave toont de bestaande i18n-tekst voor een plan zonder naam. |
| `familyMember.photo` | ja | Alleen als `isSafeImageDataUrl` slaagt, anders geen foto (#4). |
| `aspects[]` en hun volgorde | ja | De volgorde van het plan is de volgorde in elke weergave. |
| `aspect.title` | ja | Platte tekst. Leeg: `reading.naamloos`. |
| `aspect.color` | ja | Al gevalideerd als hexcode door `normalizePlan`. Kleur is nooit de enige drager van informatie (WCAG 1.4.1). |
| `aspect.details[]`, `content`, `sections[]` | ja | Als blokken volgens §2. |
| `aspect.subAspects[]` | ja, één niveau | Diepere niveaus worden niet getoond, zoals in de rest van de app. |
| `startNewRow` | **nee** | Een indelingshint van de mindmap. |
| `x`, `y` (B-54) | **nee** | Posities horen bij het werkvlak van de mindmap. |
| `width`, `height` | **nee** | Ongebruikt, ook in de mindmap. |
| `plan.id`, `createdAt`, `updatedAt`, opmerkingen, geschiedenis | **nee** | Datum en versie in een afdruk regelt #28, niet de weergave. |

### 3.2 Volgorde

De afleiding loopt **diepte eerst, in plan-volgorde**: onderdeel 1, zijn blokken, zijn subonderdelen (elk met hun blokken), dan onderdeel 2, enzovoort. Binnen een onderdeel: tekstblok, zijn kolommen, volgend tekstblok. Die volgorde bepaalt de rijen van de tabel én de volgorde van eerste voorkomen van de tabelkolommen.

### 3.3 Leeg plan en lege inhoud

- **Geen onderdelen:** het model heeft geen knooppunten, de tabel geen rijen en geen kolommen. Elke weergave toont de naam (of de tekst voor een plan zonder naam) en een i18n-melding dat het plan nog geen onderdelen heeft (`weergaven.leeg`). Geen lege tabel met alleen koppen.
- **Onderdeel zonder blokken:** het staat in elke weergave met zijn titel; in de tabel een rij met lege cellen; in het levenswiel alleen de titel.
- **Onderdeel met alleen subonderdelen:** niet leeg (zoals `ReadingView`).

### 3.4 Het model (TypeScript, voor de kern)

Normatief zijn de velden en hun betekenis, niet de namen.

```ts
/** Eén blok: een tekstblok of een kolom van een tekstblok (§2). */
export interface ViewBlock {
  id: string                       // Detail.id of DetailSection.id
  source: 'detail' | 'section'
  label: string | null             // platte tekst, zonder ':' (§2.2); null = geen label
  key: string | null               // sleutel (§2.3); null als label null is
  html: string                     // gesaneerde rest (§2.2)
}

export interface ViewGoal { html: string; text: string }   // §5.1; text = platte tekst

export interface ViewNode {
  id: string
  title: string                    // ruwe titel; de weergave vult 'naamloos' in
  color: string
  depth: 0 | 1
  blocks: ViewBlock[]
  goal: ViewGoal | null
  children: ViewNode[]             // leeg bij depth 1
}

export interface ViewModel {
  person: { name: string; photo: string | null }
  nodes: ViewNode[]
}

export interface TableColumn { key: string; label: string }

export interface TableRow {
  node: ViewNode
  parentId: string | null          // bij een subonderdeel: het id van het onderdeel
  cells: ViewBlock[][]             // cells[i] hoort bij columns[i]; [] = lege cel
  other: ViewBlock[]               // blokken zonder label (§2.6)
}

export interface TableModel { columns: TableColumn[]; hasOther: boolean; rows: TableRow[] }

export function blockLabel(html: string): { label: string | null; key: string | null; html: string }
export function labelKey(label: string): string
export function deriveViewModel(plan: FamilyPlan): ViewModel
export function deriveTable(model: ViewModel): TableModel
```

Regels voor de kern:

- **Puur:** de invoer wordt nooit gewijzigd (een bevroren plan geeft geen fout), geen globale toestand, geen React, geen netwerk, geen `console`.
- **HTML lezen:** alleen met een inert document (`new DOMParser().parseFromString(…, 'text/html')` of `<template>.content`), **nooit** met `innerHTML` op een element van het gewone document: daar laadt een `<img>` meteen, ook losgekoppeld. Elke `html` in het model is de uitvoer van `sanitizeHtml`; de weergaven tonen ze toch via `SafeHtml`, dat nog eens saneert (verdediging in de diepte, #51).
- **Labels en doeltekst zijn strings** en worden in React als tekst gezet, nooit als HTML.

## 4. Tabel

### 4.1 Kolommen en rijen

- Eerste kolom: de rijkop met de titel van het onderdeel (`<th scope="row">`). De kop van die kolom is `weergaven.tabel.onderdeel`.
- Daarna één kolom per **sleutel**, in de volgorde van eerste voorkomen (§3.2), met als kop het label van het eerste blok (§2.3).
- Als laatste, alleen als nodig: 'Andere notities' (§2.6).
- Eén rij per onderdeel, met daaronder één rij per subonderdeel, in plan-volgorde.
- **Geen** maximum aantal kolommen en **geen** samenvoegen van gelijkaardige labels (bv. `Doel` en `Doelen`): dat zou verzinnen. Een plan met veel verschillende labels geeft een brede tabel; zie §4.4 voor smalle schermen.

### 4.2 Cellen

- Een cel bevat de **rest** van elk blok met die sleutel in dat onderdeel, in plan-volgorde. **Twee blokken met hetzelfde label** in één onderdeel staan dus allebei in dezelfde cel, onder elkaar, elk in een eigen `<div>`.
- Heeft het onderdeel geen blok met die sleutel, dan is de cel **leeg** (een lege `<td>`, zonder streepje of tekst, zodat een schermlezer 'leeg' meldt).
- Een cel toont het label niet opnieuw: dat staat in de kolomkop.
- **Ingebedde tabellen** in een cel blijven tabellen (via `SafeHtml`); ze krijgen een eigen horizontaal scrollvlak als ze breder zijn dan de cel. **Afbeeldingen** (ook QR-codes) worden geschaald tot de celbreedte (`max-width: 100%`) en behouden hun `alt`.

### 4.3 Semantiek (B-09)

- Een echte `<table>` met `<caption>`: `weergaven.tabel.caption` met de naam van het kind (of de tekst voor een plan zonder naam).
- `<thead>` met `<th scope="col">` per kolom; `<tbody>` met per rij een `<th scope="row">`.
- **Subonderdelen:** visueel ingesprongen, en in de rijkop een visueel verborgen tekst `weergaven.tabel.subonderdeelVan` ("Subonderdeel van {titel}"), zodat het ook zonder opmaak herkenbaar is. Geen `aria-level` of `treegrid`: een gewone tabel is eenvoudiger en goed ondersteund.
- De kleur van het onderdeel staat als rand of vlakje naast de rijkop, nooit als achtergrond achter tekst.

### 4.4 Smal scherm (B-06, vanaf 360 px)

De tabel blijft een tabel, in een eigen scrollvlak: een `<div role="region" tabindex="0">` met als naam de caption, en een zichtbare focus. De pagina zelf krijgt **geen** horizontale scrollbalk. Een omgeklapte variant (kaart per rij) is niet nodig: daarvoor is de weergave Kaarten er.

### 4.5 Verwachting voor `examplePlan()` (in `model.ts`, het testplan "Sam")

**Tabelkolommen, exact en in deze volgorde** (na de kolom 'Onderdeel'):

| # | Kop | Komt uit |
|---|---|---|
| 1 | Situatie | School / Werk |
| 2 | Sterke punten | School / Werk |
| 3 | Uitdagingen | School / Werk |
| 4 | Sterke vakken | Vakken (subonderdeel) |
| 5 | Moeilijke vakken | Vakken |
| 6 | Weekrooster | Vakken (rest is een ingebedde tabel) |
| 7 | Gezin | Gezin & Vrienden |
| 8 | Vrienden | Gezin & Vrienden |
| 9 | Contact | Gezin & Vrienden (`startNewRow: false` wordt genegeerd) |
| 10 | Contactkaart ouders | Gezin & Vrienden (rest is een QR-afbeelding) |
| 11 | Gezondheid | Gezondheid & Welzijn |
| 12 | Slaap & voeding | Gezondheid & Welzijn |
| 13 | Welzijn | Gezondheid & Welzijn |
| 14 | CAW | Gezondheid & Welzijn (kolom van het blok 'Welzijn', §2.4) |
| 15 | Hobby's | Hobby's & Toekomst |
| 16 | Interesses | Hobby's & Toekomst |
| 17 | Doelen | Hobby's & Toekomst |
| 18 | Volgende stap | Toekomstplannen (subonderdeel) |
| 19 | Begeleiding | Toekomstplannen |

Geen kolom 'Andere notities' (elk blok heeft een label). Rijen, in deze volgorde: School / Werk, Vakken (sub van School / Werk), Gezin & Vrienden, Gezondheid & Welzijn, Hobby's & Toekomst, Toekomstplannen (sub van Hobby's & Toekomst). Elke rij heeft precies de cellen van haar eigen labels gevuld; alle andere cellen zijn leeg.

Dat dit plan 19 smalle kolommen geeft, is de eerlijke uitkomst van een plan zonder gedeelde labels. Het toont waarom §4.4 nodig is, en dat de tabel het best werkt met een sjabloon met vaste labels (B-18).

**Doel per onderdeel (§5.1):**

| Onderdeel | Doel |
|---|---|
| School / Werk | geen |
| Vakken | geen |
| Gezin & Vrienden | geen |
| Gezondheid & Welzijn | geen |
| Hobby's & Toekomst | `HBO-IT opleiding, werken als IT-specialist` (uit het blok 'Doelen') |
| Toekomstplannen | geen |

### 4.6 Verwachting voor `voorbeeldPlan()` (het voorbeeld op het startscherm, "Mika")

Kolommen: **Situatie, Doel, Acties**, geen 'Andere notities'. Rijen: Thuis en gezin, Weekritme (sub), School, Huiswerk (sub), Vrije tijd, Gezondheid en welzijn, Slaap (sub). Het doel van elk onderdeel en subonderdeel is de tekst `voorbeeld.<onderdeel>.doel` uit `nl-BE.json`, bv. voor Thuis en gezin: "Mika weet vooraf in welk huis ze welke dag is, en voelt zich rustig bij het wisselen."

## 5. Levenswiel

### 5.1 Het doel bepalen *(voorstel aan de PO)*

- Het doel van een onderdeel is de **rest van het eerste blok** (in de volgorde van §3.2, alleen de eigen blokken, niet die van subonderdelen) met sleutel **`doel`** of **`doelen`**. Een kolom (`DetailSection`) met die titel telt ook.
- Is die rest leeg, of is er geen zo'n blok, dan is er **geen doel**. We kiezen dan **nooit** een ander blok (niet het eerste, niet het langste, niet 'Acties').
- `goal.text` is de platte tekst van de rest (`textContent`, witruimte samengevouwen). Afbeeldingen en tabellen in de rest tellen niet mee in `text`; `goal.html` behoudt ze voor het tekstalternatief.
- Welke sleutels 'doel' betekenen, staat als constante in `views/model.ts` (`['doel', 'doelen']`). Het zijn woorden in de inhoud van het plan, geen UI-tekst, dus niet in i18n. Wordt de app vertaald, dan beslist de PO of daar andere woorden bij komen (§13).

### 5.2 Wat het wiel toont

- Het kind in het midden (naam en eventueel foto), één taartpunt per **hoofdonderdeel** in plan-volgorde, met de klok mee vanaf 12 uur. Subonderdelen staan niet in het wiel; wel in het tekstalternatief.
- Per taartpunt: de titel en, als er een doel is, het doel.
- **1 onderdeel:** één volledige ring. **2:** twee helften (links en rechts). **3 tot 12:** gelijke taartpunten.
- **Meer dan 12 onderdelen:** het wiel wordt niet getekend; de weergave toont het tekstalternatief met een i18n-melding (`weergaven.wiel.teVeel`). Er wordt nooit een onderdeel weggelaten.
- **Lange teksten:** in de SVG wordt de titel afgekapt na 2 regels en het doel na 4 regels, met `…`. De volledige tekst staat altijd in het tekstalternatief. Het afkappen is een weergaveregel (#160), geen deel van het model.
- **Kleur en contrast:** de taartpunt heeft de kleur van het onderdeel; de tekstkleur is zwart of wit, wat het hoogste contrast geeft (WCAG-formule). Eén van beide haalt voor elke kleur minstens 4,58:1, dus 4,5:1 is altijd haalbaar. In donker thema blijft het wiel op een licht blad.

### 5.3 Tekstalternatief (B-09)

- De `<svg>` heeft `role="img"` en een korte naam `weergaven.wiel.naam` ("Levenswiel van {naam}").
- In de pagina staat een lijst (`<ul>`) met per hoofdonderdeel de titel, het **volledige** doel (of `weergaven.wiel.geenDoel`) en de subonderdelen met hun doel. De lijst is zichtbaar of uitklapbaar met een knop met `aria-expanded`; standaard dicht op een breed scherm, open op een smartphone (#160 kiest, de inhoud ligt vast).

## 6. Boom en Kaarten

### 6.1 Boom

- Het kind bovenaan, de hoofdonderdelen naast elkaar eronder, de subonderdelen onder hun onderdeel. Diepte: hoofdonderdeel en één niveau subonderdelen.
- Per knooppunt alleen de **titel** (met de kleur als rand). De tekstblokken staan in de tabel en de kaarten. *(Voorstel: het design 'Visualisatie · Boom' kon de architect niet openen; toont het design meer, dan beslist de PO in de review van deze spec.)*
- Semantiek: geneste lijsten in leesvolgorde; de verbindingslijnen zijn decoratief en `aria-hidden`.
- **Grootte:** een plan met **6 hoofdonderdelen met elk 3 subonderdelen** moet op een staand A4 (210 × 297 mm) passen, bij een tekst van minstens 9 pt. Bij meer dan 6 hoofdonderdelen slaat de rij om naar een volgende rij onder de eerste; bij afdrukken mag de boom dan meer pagina's beslaan. Er wordt nooit iets weggelaten en nooit verder geschaald dan 9 pt.
- Op een smartphone (< 600 px, `useIsPhone`): verticaal, één onderdeel per rij met de subonderdelen ingesprongen eronder.

### 6.2 Kaarten

- Eén kaart per hoofdonderdeel, in plan-volgorde, met de kleur als bovenrand, de titel als kop, de **volledige** tekstblokken (label vet, gevolgd door de rest, zoals in de leesweergave) en de kolommen, en de subonderdelen als lijst in de kaart, elk met hun eigen tekstblokken.
- De kaarten staan in een lijst; elke kaart heeft een kop op hetzelfde niveau; subonderdelen hebben een kop één niveau lager.
- Tot 600 px onder elkaar, breder in een raster.
- Afdrukoptie **'Elke kaart op een eigen blad'** (#161): een selectievakje in de afdrukbalk, alleen in de pagina-state, standaard uit. Een kaart die langer is dan een blad, loopt door op het volgende blad.

## 7. Weergavekeuze

- **Plaats:** bovenaan het rechterpaneel (het afdrukvoorbeeld, `.preview-pane`), boven de balk met papierformaat en oriëntatie. De weergaven vervangen wat dat paneel toont (vandaag de mindmap). De werkruimte links (Overzicht en Stap voor stap, met de documentweergave) blijft ongewijzigd: daar en in de mindmap wordt bewerkt (B-53, B-54).
- **Vorm:** een knoppengroep (`role="group"`) met de toegankelijke naam `weergaven.keuze` ("Toon het plan als"), een knop per beschikbare weergave (Mindmap, Boom, Tabel, Kaarten, Levenswiel) en `aria-pressed="true"` op precies één knop. Een andere naam dan de bestaande navigatie `app.weergave`, zodat een schermlezer de twee groepen uit elkaar houdt. Standaard: Mindmap. Met alleen de mindmap in het register is de groep verborgen (#158).
- **Paginakeuze:** papierformaat (A4/A3) en oriëntatie blijven één keuze voor alle weergaven en gelden voor afdruk en export van de gekozen weergave. Een andere weergave kiezen verandert het formaat **niet** automatisch (geen onverwachte wijziging, WCAG 3.2.2). Boom en levenswiel zijn ontworpen voor staand; liggend schalen ze binnen het blad.
- **Wisselen is een wijziging van het plan** (B-56, §10): één undo-stap, en het plan wordt bewaard zoals elke andere wijziging, maar zonder geschiedenisregel en dus zonder auteurschap in de dossier-PDF (B-57, §10).
- **Alleen-lezen (B-15) en ander alleen-lezen** (nieuwere payload, laden): de keuze werkt **alleen op het scherm**. Ze leeft in het geheugen van het tabblad, verandert het plan niet (geen undo-stap, geen autosave) en valt weg bij een ander plan of zodra bewerken weer kan (§10). *(Rechtgezet in #158: deze zin stond hier vóór B-56 als "ze wijzigt het plan niet", wat §10 tegensprak.)*
- **Modus `shared`** ([ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md)): de keuze werkt en zit in het plan, dus ze volgt het plan: in deze modus bewaart de autosave alleen in het geheugen van het tabblad. Ze komt nooit in `localStorage`, `sessionStorage`, IndexedDB of Cache Storage. Wissen (`wipe.ts`) wist het plan en dus ook de keuze: een nieuw plan toont de mindmap.
- Op een smartphone: de groep slaat om, aanraakdoelen minstens 24 × 24 px (WCAG 2.5.8; in de app 44 × 44 px, zoals elk tikdoel op touch en smal scherm), geen paginabrede scrollbalk. De mindmap houdt er haar hoogte; de pagina wordt hoger, niet breder.

## 8. Alleen-lezen

- Boom, Tabel, Kaarten en Levenswiel bevatten **geen** bewerkbaar veld (`input`, `textarea`, `select`, `contenteditable`) en geen sleep- of verplaatsbediening.
- Een knop 'Bewerk in mindmap' per onderdeel komt **niet nu**. Wie wil bewerken, kiest Mindmap of gebruikt de werkruimte links. Komt de vraag in de pilot terug, dan wordt het een apart issue.
- Een klik op een onderdeel in een nieuwe weergave doet niets (anders dan in de mindmap, waar een klik naar de werkruimte springt). Zo is er geen verborgen bediening.

## 9. Afdruk en beeldexport per weergave

| Weergave | Afdruk | Lang of groot |
|---|---|---|
| Mindmap | Ongewijzigd (`mindmap-bewerken.md` §9) | Ongewijzigd |
| Boom | Gekozen formaat en oriëntatie, geschaald om te passen | Groter dan §6.1: meer pagina's, geen kleinere tekst dan 9 pt |
| Tabel | Gekozen formaat; liggend aangeraden maar niet opgelegd | Meer pagina's; `thead` herhaald (`display: table-header-group`); rijen `break-inside: avoid` (een rij langer dan een blad splitst toch) |
| Kaarten | Gekozen formaat; kaarten `break-inside: avoid` | Optie 'Elke kaart op een eigen blad' (§6.2) |
| Levenswiel | Eén blad, geschaald om te passen | Meer dan 12 onderdelen: het tekstalternatief wordt afgedrukt |

Voor alle nieuwe weergaven:

- De afdruk gebruikt HTML met `@media print`, geen gegenereerd beeld. Alleen het plan staat erin: geen weergavekeuze, menu, knoppen, zijpaneel of focusring.
- **Altijd het lichte blad**, ook in donker thema.
- **Beeldexport** (PNG, SVG) gebruikt de bestaande route via `html-to-image` en `fontEmbed.ts`, gedeeld en niet per weergave gekopieerd. De export bevat de **volledige** inhoud, niet alleen wat op het scherm past. Het levenswiel mag als SVG rechtstreeks exporteren.
- Geen netwerkverkeer tijdens afdrukken of exporteren (lettertypes en afbeeldingen zijn ingebed, ADR-0001).
- De dossierwaardige PDF (B-02, #28) valt buiten deze spec; #161 schrijft in #28 hoe die dezelfde weergaven kan gebruiken.
- **Gebouwd in #161:** `.app-weergave` op de app-schil en de regels onder `@media print` in `app.css` (alleen het vlak blijft over, altijd licht via de `--sheet-*`-tokens); `views/exportWeergave.ts` is de gedeelde route voor PNG en SVG (klasse `weergave-exporteren`, `filter` zonder knoppen, volledige breedte en hoogte, witte achtergrond). Het levenswiel drukt zijn tekstalternatief mee af (twee kolommen op 9 pt); bij veel subonderdelen loopt die lijst door op een tweede blad.
- **Gevolgen voor de dossier-PDF (#28):** het menu-item 'Exporteren als PDF' werkt nog alleen voor de mindmap (`PlanPreview.exportPdf`); bij een andere weergave meldt het dat de PDF niet gemaakt kon worden. Een PDF van Boom, Tabel, Kaarten of Levenswiel kan later dezelfde `.view-pane` als bron nemen, maar vraagt een eigen tekstlaag per weergave (nu leest `sheetOps` de absoluut gepositioneerde kaarten van de mindmap). Tot dan is 'Afdrukken' met 'Opslaan als PDF' van de browser de route voor die weergaven; die PDF is niet getagd en heeft niet de dossierkop met auteurs en versie.

## 10. Bewaren

**Beslist door de PO (2026-12-16, #156, B-56): de gekozen weergave staat in het plan zelf.** Ze reist mee met het bestand, naar een ander toestel en in de afdruk. Gebouwd in #158: payloadveld `view`, `schemaVersion` 4 ([`bestandsformaat.md`](bestandsformaat.md) §3.1 en §4), de allowlist en het register in `apps/gezinsplan/src/views/registry.ts`, de groep in `components/ViewSwitcher.tsx`.

- Een nieuw optioneel veld in de payload, bv. `view: "mindmap" | "boom" | "tabel" | "kaarten" | "levenswiel"`, met een allowlist. Een onbekende of ontbrekende waarde geeft de mindmap, zonder log.
- Dat vraagt **`schemaVersion` 4** volgens [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md) punt 4: migratie 3 → 4 zonder verlies, fixtures en tests per versie; een oudere app opent een v4-plan alleen-lezen. Zet de spec in `bestandsformaat.md` bij.
- In een versleuteld bestand zit het veld in de ciphertext (ADR-0012, ADR-0016).
- Samenvoegen (ADR-0006, #23): de recentste keuze wint; er komt nooit een conflictvraag voor de weergave.
- Wisselen van weergave is een wijziging van het plan: één undo-stap, en het plan wordt bewaard zoals elke andere wijziging.
- **Maar wisselen is geen bewerking van de inhoud** (PO, 2026-12-16, PR #164): er komt **geen geschiedenisregel** ("Plan bewerkt" of een andere) en de gebruiker telt daardoor niet als auteur in de dossier-PDF ([B-57](beslissingen.md), [`pdf-export.md`](pdf-export.md) §1). Wat wel verandert: `view`, `updatedAt`, de autosave en (zodra die er is) de eTag. Een bestaande regel "Plan bewerkt" wordt door een wissel ook niet verlengd. Technisch: `setView` gaat door `change` met `{ authored: false }`, dat de undo-stap maakt maar `noteEdit` overslaat; de wissel heeft geen samenvoegsleutel, dus elke wissel blijft precies één eigen undo-stap en undo brengt de vorige weergave terug zonder de inhoud te raken. Er was daarom geen afwijking van "één undo-stap" nodig.
- Modus `shared` (ADR-0007, B-01): de keuze zit in het plan, dus ze volgt het bestand of de cloud van de organisatie. Er komt **niets** over de weergave in `localStorage`, `sessionStorage` of een andere opslag op het toestel.
- Een alleen-lezen plan (bv. een v4-plan in een oudere app, of een plan uit een gedeelde map zonder schrijfrechten): wisselen kan wel op het scherm, maar wordt niet bewaard.

## 11. Bewust niet in deze spec

- Een **tijdlijn**: vraagt datums bij acties, en die bestaan niet in het formaat.
- **Bewerken** in de nieuwe weergaven, en een knop 'Bewerk in mindmap' (§8).
- Een **labelveld** in het formaat (`Detail.label`). Dat zou de labelregel overbodig maken, maar vraagt een nieuwe `schemaVersion`; als de pilot toont dat de conventie te broos is, wordt het een apart voorstel.
- Labels samenvoegen of vertalen (`Doel` en `Doelen` als één tabelkolom, `Goal` als doel).
- Meer dan één niveau subonderdelen.
- De PDF zelf (#28) en de presentatiemodus (#35).

## 12. Foutgevallen en beveiliging

### 12.1 Foutgevallen

| Geval | Gedrag |
|---|---|
| Leeg plan | §3.3, geen fout |
| Titel leeg | `reading.naamloos` in de weergave; het model geeft `''` |
| Foto geen veilige data-URL | Geen foto (`photo: null`) |
| Tekstblok met ongeldige of kwaadaardige HTML | Eerst gesaneerd; wat overblijft, volgt §2 |
| Vet stuk zonder tekst (`<strong></strong>`, `<strong>:</strong>`) | Geen label |
| Label langer dan 60 tekens | Geen label; het blok gaat naar 'Andere notities' |
| Diepere subonderdelen | Niet getoond, niet in het model |
| Zeer breed plan (veel labels) | Alle kolommen; scrollvlak (§4.4) |
| Zeer lang plan | Alle rijen; meer pagina's bij afdrukken |

De afleiding gooit geen fout voor inhoud die door `normalizePlan` kwam. Ze logt niets. Fouten en logs bevatten nooit een label, titel, naam of doel (B-16).

### 12.2 Beveiligingsoverwegingen

1. **Elk plan is onbetrouwbare invoer** (een `.gpl` of `.binnenzak` van iemand anders). De afleiding leest alleen gesaneerde HTML (`sanitizeHtml`, DOMPurify) en de weergaven saneren bij het tonen nog eens (`SafeHtml`).
2. **Geen uitvoering bij het lezen.** HTML wordt geparst in een inert document (§3.4), nooit via `innerHTML` op een element van de pagina: een `<img onerror>` mag tijdens de afleiding niet laden of uitvoeren, ook niet vóór het saneren.
3. **Labels en doelen zijn platte tekst.** `<strong>&lt;img src=x onerror=alert(1)&gt;:</strong>` geeft het label `<img src=x onerror=alert(1)>` als string; React toont het als tekst. In de SVG van het levenswiel komt tekst alleen via tekstknooppunten, nooit via `dangerouslySetInnerHTML`.
4. **Kleuren** komen uit `normalizePlan` (alleen hexcodes); de weergaven gebruiken ze alleen als `fill`, rand of achtergrond, nooit in een stijl-string.
5. **Afbeeldingen** blijven data-URL's (ADR-0003 punt 6, #4). Geen nieuwe afbeeldingsbron, geen extern lettertype.
6. **Geen netwerk, geen nieuwe dependency, geen nieuw domein.** CSP en service worker blijven ongewijzigd (ADR-0017). De privacy-guard blijft groen.
7. **Beschikbaarheid.** De afleiding is lineair in de grootte van het plan (dat al begrensd is op 10 MB, ADR-0003). Geen geneste lussen over alle blokken per kolom: kolommen worden in één doorgang met een `Map` per sleutel opgebouwd.
8. **Gedeeld toestel.** De afleiding en de weergaven schrijven niets naar blijvende opslag.

## 13. Testgevallen

Alle plannen in tests zijn verzonnen. Geen echte namen, scholen of situaties.

### 13.1 Kern (#157 deel 2), Vitest

1. **Label met dubbelpunt in het vet:** `<p><strong>Situatie:</strong> tekst</p>` → label `Situatie`, sleutel `situatie`, rest `<p>tekst</p>`.
2. **Dubbelpunt na het vet:** `<strong>Doel</strong>: tekst` → label `Doel`, rest zonder `:`.
3. **`<b>` telt als vet:** `<b>Acties:</b> x` → label `Acties`.
4. **Geen label:** vet niet aan het begin; vet zonder dubbelpunt; cursief met dubbelpunt; begint met een lijst; begint met een afbeelding; `<h2>Doel:</h2>`; `<strong>:</strong>`; `<strong></strong>`. Elk → `label: null`, rest = volledige gesaneerde HTML.
5. **Te lang:** een vet stuk van 61 tekens dat op `:` eindigt → geen label; van 60 tekens → wel.
6. **Sleutel:** `Doel:`, ` doel :`, `DOEL`, `Doel :` en `Do  el`→ respectievelijk `doel`, `doel`, `doel`, `doel`, `do el`; `Doelen` ≠ `Doel`; `Résumé` ≠ `Resume`.
7. **Kolomkop volgt het eerste voorkomen:** onderdeel A `Doel:`, onderdeel B `DOEL:` → één kolom met kop `Doel`.
8. **Kolomvolgorde:** A met `Situatie`, `Acties`; B met `Doel`, `Situatie` → kolommen `Situatie`, `Acties`, `Doel`.
9. **Subonderdelen in de volgorde:** A met sub A1 (label `X`), B met label `Y`; A zelf label `Z` → kolommen `Z`, `X`, `Y`; rijen A, A1 (`parentId` = A), B.
10. **Lege cel:** B heeft `Acties` niet → `cells[acties]` is `[]` voor B.
11. **Twee blokken met hetzelfde label** in één onderdeel → beide in dezelfde cel, in plan-volgorde.
12. **Blokken zonder label:** komen in `other`, `hasOther` is `true`, en er is geen tabelkolom met een verzonnen kop; zonder zulke blokken is `hasOther` `false`.
13. **Kolommen (`DetailSection`):** een tekstblok `Welzijn:` met kolom `CAW` → twee blokken, `CAW` meteen na `Welzijn`; een kolom met titel `Doel:` heeft sleutel `doel`; een kolom met lege titel komt in `other`; een kolom met lege titel en lege inhoud telt niet.
14. **Lege blokken:** een tekstblok met lege content telt niet (zijn kolommen wel); `<strong>Doel:</strong>` met lege rest geeft een kolom en een cel met een blok met lege `html`.
15. **Doel met blok 'Doel':** → `goal.text` is de rest als platte tekst, `goal.html` de rest.
16. **Doel met blok 'Doelen':** idem.
17. **Doel bij beide:** eerst `Doelen`, dan `Doel` → het eerste (`Doelen`).
18. **Doel als kolom:** een `DetailSection` met titel `Doel` → het doel.
19. **Geen doel:** een onderdeel met `Situatie` en `Acties` → `goal: null`; een onderdeel zonder blokken → `goal: null`; `<strong>Doel:</strong>` met lege rest → `goal: null`.
20. **Doel van een subonderdeel telt niet voor het onderdeel:** sub met `Doel`, onderdeel zonder → onderdeel `goal: null`, sub heeft een doel.
21. **Genegeerde velden:** `startNewRow`, `x`, `y`, `width`, `height` veranderen het model niet (twee plannen die alleen daarin verschillen, geven een gelijk model).
22. **Diepere niveaus:** een sub-subonderdeel staat niet in het model.
23. **Leeg plan:** `nodes: []`, `columns: []`, `rows: []`, `hasOther: false`.
24. **Foto:** een veilige data-URL blijft; `https://…` en `data:image/svg+xml,…` geven `null`.
25. **`examplePlan()`:** exact de 19 kolommen van §4.5 in die volgorde, geen `hasOther`, de 6 rijen van §4.5, en de doelen van §4.5.
26. **`voorbeeldPlan()`:** kolommen `Situatie`, `Doel`, `Acties`; elk onderdeel en subonderdeel heeft als doel de i18n-tekst van §4.6.
27. **Willekeurige labels:** een plan met `Wat loopt goed`, `Zorgen`, `Afspraak met school` (geen `Situatie`, `Doel` of `Acties`) → precies die kolommen, `goal: null` overal.
28. **Kwaadaardige HTML in een label:** `<strong>&lt;img src=x onerror=alert(1)&gt;:</strong>` → label is de string `<img src=x onerror=alert(1)>`; `<strong><img src=x onerror=alert(1)>Doel:</strong> x` → label `Doel` en geen `onerror` in `html`; een gespioneerde `window.alert` en een `onerror`-teller worden niet aangeroepen; geen `<img>` in het gewone document na de afleiding.
29. **Puur:** `deriveViewModel` en `deriveTable` op een diep bevroren plan gooien niet, en een `structuredClone` van het plan vóór de afleiding is diep gelijk aan het plan erna.
30. **Geen logs:** met gespioneerde `console.*` roept de afleiding van tests 25 tot 28 niets aan.
31. **Groot plan:** 200 onderdelen met elk 10 verschillende labels geeft 2000 kolommen binnen een redelijke tijd (geen kwadratisch gedrag; meetbaar als test met een ruime grens, bv. < 1 s in jsdom).

### 13.2 Voor de volgende issues

- **#158:** de groep heeft een naam en precies één `aria-pressed="true"`; Tab, Enter en Spatie; een testweergave in het register verschijnt als knop; met alleen de mindmap is de groep verborgen; kiezen is één undo-stap en wordt bewaard (B-56, §10), zonder nieuwe geschiedenisregel en zonder auteurschap in de dossier-PDF (B-57); in alleen-lezen (B-15) werkt de keuze alleen op het scherm en verandert het plan niet (geen undo-stap, geen autosave); in de modus `shared` blijft ze in het plan in het geheugen; na kiezen niets nieuw in `localStorage`, `sessionStorage` of IndexedDB in de modus `shared`. *(Rechtgezet in #158 in de lijn van §10 en B-56.)*
- **#159 Boom:** elk onderdeel en subonderdeel van het voorbeeldplan in plan-volgorde, geen andere titels; geneste lijst; lijnen `aria-hidden`; 6 × 3 past binnen 210 × 297 mm; geen bewerkbaar veld; op 360 px geen horizontale scrollbalk.
- **#159 Tabel:** `<caption>`, `scope="col"`, `scope="row"`; de kolommen van §4.5 en §4.6; een lege cel is een lege `<td>`; 'Andere notities' alleen als nodig en als laatste; 'Subonderdeel van …' in de DOM; scrollvlak met `role="region"`, naam en `tabindex="0"`; een ingebedde tabel en een QR-afbeelding in een cel blijven zichtbaar met `alt`.
- **#160 Kaarten:** elk onderdeel en subonderdeel in precies één kaart, in plan-volgorde; kop per kaart, subonderdelen als lijst; op 360 px één kolom; geen bewerkbaar veld.
- **#160 Levenswiel:** 1, 2, 3 en 12 onderdelen geven niet-overlappende hoeken die samen 360° zijn; 13 onderdelen tonen de lijst en de melding; zonder doel alleen de titel; een doel van 500 tekens is afgekapt in de SVG en volledig in het alternatief; `role="img"` met naam; tekst op elke kleur van `COLORS`, `#ffffff`, `#000000` en `#777777` haalt 4,5:1.
- **#161:** `@media print` verbergt de bediening; `thead` herhaalt; 'Elke kaart op een eigen blad' geeft een paginaeinde na elke kaart en zonder optie niet; boom en wiel van 6 onderdelen op één staand A4; licht blad in donker thema; een export van een tabel met 20 onderdelen bevat de laatste rij; geen verzoek naar een extern domein tijdens afdrukken of exporteren.
- **Epic #162:** voor het voorbeeldplan tonen alle vijf weergaven elk onderdeel en subonderdeel en geen tekst die niet in het plan of in i18n staat; axe 0 overtredingen in licht en donker, ook op 360 px.

## 14. Open vragen en wat we niet weten

- **De PO beslist** over de labelregel (§2.1, met de vorm `<strong>Doel</strong>:` en de grens van 60 tekens), over kolommen als eigen blok (§2.4) en over de bepaling van het doel (§5.1).
- **Welk voorbeeldplan bedoeld is.** Het issue noemt `examplePlan()` ("Sam" in `model.ts`). Dat plan wordt alleen nog in tests gebruikt; het voorbeeld op het startscherm is `voorbeeldPlan()` ("Mika", `voorbeeld.ts`). De spec geeft voor beide de verwachting (§4.5, §4.6). Het epic (#162) spreekt van "het voorbeeldplan"; de weergave-issues testen best met `voorbeeldPlan()`, want dat zien gebruikers.
- **Het design.** Het canvas met de artboards 'Visualisatie · Boom', 'Overzichtstabel', 'Kaartenraster' en 'Levenswiel' kon de architect niet openen. Wat de boom per knooppunt toont (§6.1), de afkapgrenzen van het wiel (§5.2) en de precieze plaats van de knoppengroep (§7) zijn voorstellen; wijkt het design af, dan corrigeert de PO in de review.
- **Hoe begeleiders vandaag labels schrijven,** weten we niet: er is geen telemetrie (ADR-0001), en dat is goed zo. Als de pilot toont dat labels vaak anders geschreven worden (`Doel -`, `Doel.`, een kop), is dat een signaal voor een labelveld in het formaat (§11).
- **Vertaling van de doelwoorden.** `doel` en `doelen` zijn Nederlands. Een Franstalige voorziening schrijft `Objectif`. Dat lost deze spec niet op (§5.1, §11).
- **Nummering in `beslissingen.md`.** De goedkeuring van deze spec wordt B-55. Als #156 eerder een nummer neemt, schuift het nummer op; de inhoud niet.

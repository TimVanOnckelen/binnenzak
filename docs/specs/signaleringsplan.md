# Spec: Signaleringsplan (inhoud, payload, ID's, samenvoegen, afdruk en privacy)

- **Status:** Aanvaard door de PO (2026-12-17, comment op PR [#197](https://github.com/TimVanOnckelen/binnenzak/pull/197), [#171](https://github.com/TimVanOnckelen/binnenzak/issues/171)); B-67. De antwoorden van de PO van 2026-12-16 staan in §13.1. Voor de open vragen in §13.2 geldt het voorstel tot de PO anders beslist; de vragen 8 tot 10 zitten niet in v1.
- **Gebruikt door:** schema en fixtures (#175), ID's en samenvoegen (#176), skelet (#177), geschiedenis, opmerkingen en diagnose (#178), editor (#180), contactpersonen (#181), afdruk en poster (#182), presentatie (#183), dossier-PDF (#184), startsjablonen (#185), gedeeld toestel (#188), toegankelijkheid (#189), e2e (#190), DPIA (#191), Word-export (#192) en Word-import (#193). Samenvoegscherm: #23. Epic: #195.
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md), [ADR-0004](../adr/0004-versleuteling-toestelsleutel-en-passkey.md), [ADR-0006](../adr/0006-samenwerken-asynchroon-via-organisatiecloud.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [ADR-0012](../adr/0012-versleuteld-bestand-verbergt-history-comments-lock.md), [ADR-0015](../adr/0015-bestandshandles-recente-documenten.md), [ADR-0016](../adr/0016-onbekende-envelopvelden-bij-versleuteld-bestand.md); B-01, B-02, B-06, B-07, B-09, B-16, B-18, B-19, B-20, B-22, B-24, B-30, B-35, B-54, B-55, B-57 en B-58 tot B-65. Bij twijfel wint een aanvaarde ADR. **Deze spec past geen ADR aan en vraagt geen nieuwe ADR** (§12).
- **Licentie:** §2 en §3 (het inhoudsmodel en de payload) horen bij de open bestandsspec en vallen onder CC BY 4.0, zoals [`bestandsformaat.md`](bestandsformaat.md) (B-21).

De woorden **moet**, **mag** en **mag niet** zijn normatief.

## 0. Samenvatting

- Een signaleringsplan is een `.binnenzak`-bestand met `app: "signaleringsplan"` en een eigen payload vanaf **`schemaVersion` 1** (ADR-0003, B-20). Geen nieuwe `formatVersion`, geen nieuw envelopveld.
- Het plan heeft een **plankop** (voornaam of koppelwoord, optioneel achternaam en foto, datum opgesteld, volgende evaluatie, wie het opstelde), **1 tot 6 fasen** en een lijst **contactpersonen** voor het hele plan.
- Een nieuw plan heeft drie fasen: **groen, oranje, rood** (B-62). Fasen zijn toe te voegen, te hernoemen, te herordenen en te verwijderen, met minstens één. Elke fase heeft een **toon** uit een vaste reeks van zes, en elke toon heeft een kleur, een pictogram (vorm) en een patroon (§7).
- Per fase vier lijsten met korte items: signalen, wat begeleiders doen, wat begeleiders niet doen, en triggers. Een item heeft **beperkte opmaak**: vet, cursief en een opsomming, als een kleine, vaste subset van HTML die altijd door de sanitizer gaat (§2.3, §3.3). Hoogstens 300 zichtbare tekens.
- Alles staat in de payload. In een versleuteld bestand is dat dus allemaal ciphertext; leesbaar blijven alleen de velden van ADR-0012 punt 2 (§3.6).
- Samenvoegen gebeurt per stabiele ID, drieweg tegen de gemeenschappelijke basis (ADR-0006, #23). Een conflict in een **fase of contactpersoon wordt nooit automatisch opgelost**: geen voorselectie en geen keuze "alles van mij" (§4.3). Dat geldt voor elke fase, niet alleen voor rood, omdat "rood" met vrije fasen niet meer betrouwbaar te herkennen is (beslist door de PO, §13.1 vraag 1).
- De gekozen weergave (**bord** of **leesversie**) staat in het plan, in het veld `view`, zoals B-56 voor Gezinsplan. Een smartphone toont altijd de leesversie, zonder het veld te wijzigen (§6.1).
- Namen, telefoonnummers en de voornaam komen **nooit** in `document.title`, de recente-documentenlijst, het diagnoserapport, een log, een foutmelding of een geschiedenisregel (§5).
- Afdruk: standaard **A4 liggend**, poster **A3 liggend** plus een vector-PDF. Minimale tekst **10 pt op A4 en 14 pt op A3**, presentatie minstens **16,5 pt** (22 CSS-px) (§6).
- Contactpersonen: de poster en de gewone afdruk tonen standaard alleen de rol en "wanneer bellen"; de dossier-PDF toont standaard alles behalve de foto (§5.3).
- Geen nieuwe dependency in deze spec. De sanitizer (DOMPurify) en de editor (tiptap) bestaan al in Gezinsplan en verhuizen naar `packages/` (B-61, §3.10). Word-export en -import (B-65) krijgen een bibliotheek die in hun eigen PR gemotiveerd wordt (§8).

## 1. Begrippen

| Woord | Betekenis |
|---|---|
| Plan | De payload van één signaleringsplan voor één cliënt. |
| Plankop | Gegevens over het plan zelf: naam van de cliënt, data, opsteller, foto (`kop`). |
| Fase | Een toestand van de cliënt, bv. groen (rustig), oranje (spanning), rood (crisis). Volgorde = volgorde in `fasen[]`, van rustig naar crisis. |
| Toon | De vaste visuele identiteit van een fase: kleur, pictogram en patroon (§7). Eén van `groen`, `oranje`, `rood`, `blauw`, `paars`, `grijs`. |
| Lijst | Een van de vier lijsten van een fase: `signalen`, `doen`, `nietDoen`, `triggers`. |
| Item | Eén punt in een lijst: een korte tekst met beperkte opmaak (vet, cursief, opsomming) en een eigen ID. |
| Zichtbare tekst | De tekst van een item zoals de lezer hem ziet, zonder tags (§3.3). De limiet van 300 tekens telt die tekst. |
| Contactpersoon | Iemand die gebeld kan worden: naam, rol, telefoonnummer, wanneer bellen, en in welke fasen. |
| Bord | De hoofdweergave: de fasen naast elkaar in gekleurde vlakken (§6.1). |
| Leesversie | De fasen onder elkaar, als één doorlopende tekst (§6.1). Altijd de weergave op smartphone. |
| Weergave | De keuze tussen bord en leesversie, bewaard in het plan (`view`, §6.1). |
| Basis | De versie van het bestand die beide kanten gemeenschappelijk hebben, voor het samenvoegen (#23). |

## 2. Inhoudsmodel

### 2.1 Plankop

| Veld | Wat | Verplicht | Opmerking |
|---|---|---|---|
| Voornaam of koppelwoord | Hoe de cliënt in het plan heet | Ja, mag leeg | Een koppelwoord (bv. initialen of een bijnaam) mag. De hulptekst in de editor zegt dat. |
| Achternaam | | Nee | Komt standaard niet op de afdruk (B-63). |
| Foto | Ingebedde afbeelding | Nee | Eén foto. Standaard niet op de afdruk (B-63). |
| Opgesteld op | Datum | Nee | |
| Volgende evaluatie | Datum | Nee | De app waarschuwt in de editor als de datum voorbij is; geen melding buiten de app. |
| Opgesteld door | Vrije tekst, bv. "Team Vlinder" of namen | Nee | Een naam van een begeleider is een persoonsgegeven, maar hoort bij het dossierstuk (B-02). |

### 2.2 Fasen

- Een nieuw plan heeft drie fasen, in deze volgorde: **Groen** (toon `groen`), **Oranje** (toon `oranje`), **Rood** (toon `rood`), met als standaardomschrijving "Rustig", "Spanning" en "Crisis" (i18n, B-07).
- Een fase heeft: een **naam** (1 tot 40 tekens), een **toon**, een optionele korte **omschrijving** (hoogstens 200 tekens) en de vier lijsten.
- **Toevoegen:** de nieuwe fase krijgt de eerste toon die nog niet gebruikt wordt, in de volgorde `groen, oranje, rood, blauw, paars, grijs`, en de naam van die toon. **Hoogstens 6 fasen** in de editor (B-62). Bij 6 fasen is de knop "Fase toevoegen" uitgeschakeld, met een zichtbare uitleg.
- **Hernoemen, herordenen, toon wijzigen:** mag. Herordenen kan met knoppen ("Eerder", "Later"), niet alleen met slepen (WCAG 2.5.7).
- **Verwijderen:** mag, behalve de laatste overblijvende fase. Een fase met inhoud verwijderen vraagt een bevestiging en is ongedaan te maken.
- **Twee fasen met dezelfde toon:** de editor laat dat niet toe (de keuzelijst toont gebruikte tonen als uitgeschakeld). Een bestand met een dubbele toon (bv. na samenvoegen) is wel geldig; de app toont het en vermeldt in de editor dat twee fasen dezelfde kleur hebben. Op het bord en de afdruk blijven ze te onderscheiden door naam en volgnummer.

### 2.3 Lijsten per fase

| Lijst | Kop in de app (nl-BE) | Wat |
|---|---|---|
| `signalen` | Signalen | Wat je ziet of hoort bij de cliënt in deze fase. |
| `doen` | Wat helpt | Wat begeleiders in deze fase doen. |
| `nietDoen` | Wat niet helpt | Wat begeleiders in deze fase niet doen. |
| `triggers` | Wat dit kan uitlokken | Situaties die de cliënt naar deze fase kunnen brengen. |

- **Triggers per fase** (de keuze die het issue vroeg): zo hoort elke trigger bij de fase waar hij naartoe leidt, en hebben alle lijsten dezelfde vorm. Een lege lijst wordt op het bord en de afdruk niet getoond.
- **Items hebben beperkte opmaak** (beslist door de PO, §13.1 vraag 2): **vet**, *cursief* en **één niveau opsomming** binnen het item, verder niets. Geen koppen, geen links, geen afbeeldingen, geen tabellen, geen kleur, geen onderstreping, geen genummerde lijst. Zo blijft het onderscheid tussen items op het bord en de poster duidelijk, en kan een begeleider toch één woord benadrukken ("**niet** aanraken") of een korte reeks stappen opsommen.
- Een item is één alinea of een paar korte alinea's, met eventueel een opsomming. Hoogstens **300 zichtbare tekens** in de editor (§3.3): de tags tellen niet mee, zodat vet zetten de begeleider geen tekens kost.
- **Editor (#180):** een beperkte versie van de editor van Gezinsplan (`RichText`, tiptap), met alleen alinea, harde regelbreuk, vet, cursief, opsomming en undo. Knoppen en sneltoetsen: Ctrl/Cmd+B, Ctrl/Cmd+I, en een knop "Opsomming". Een teller toont "x van 300" zodra de begeleider boven 250 zichtbare tekens komt (met `aria-live="polite"`, alleen bij het overschrijden van 250 en 300, niet bij elke toets).
- **Plakken** (ook uit Word): vet, cursief en opsommingen blijven; al de rest valt weg en de tekst blijft. Wat geplakt wordt, blijft in hetzelfde item. Zou het item daardoor boven de limiet komen, dan weigert de editor het plakken met een melding ("Deze tekst is te lang voor één item. Verdeel hem over meer items."). De editor kapt nooit stil af.
- Hoogstens **20 items per lijst** in de editor.

### 2.4 Contactpersonen

- Eén lijst voor het hele plan, met per contactpersoon de fasen waarin hij getoond wordt (`faseIds`). Zo staat een telefoonnummer maar één keer in het plan, en is het in oranje en rood altijd hetzelfde.
- Velden: **rol** (verplicht, mag leeg; bv. "Coördinator van wacht", "Mama"), **naam** (optioneel), **telefoonnummer** (optioneel), **wanneer bellen** (optioneel, vrije tekst).
- Dataminimalisatie: de hulptekst raadt aan een rol te gebruiken waar een naam niet nodig is ("Nachtdienst" in plaats van een naam).
- Hoogstens **20 contactpersonen** in de editor.
- Een contactpersoon wordt nooit aangevuld uit een adresboek, de Microsoft Graph of de browser (`autocomplete="off"` op de velden).

### 2.5 Wat bewust niet in het model zit (v1)

Een status "besproken met de cliënt", pictogrammen of foto's per item, een vrij tekstveld "over mij", een eigen kleur buiten de zes tonen, en opmaak buiten de subset van §3.3.1 (links, koppen, afbeeldingen, tabellen in een item). Zie §13.2.

## 3. Payload `schemaVersion` 1

### 3.1 Envelop

Zoals [`bestandsformaat.md`](bestandsformaat.md) §2, met:

```jsonc
{
  "formatVersion": 1,
  "app": "signaleringsplan",
  "schemaVersion": 1,
  "kind": "document",            // of "template" (B-18, #185)
  "id": "…", "createdAt": "…", "updatedAt": "…",
  "lock": null, "history": [], "comments": [], "encryption": null,
  "payload": { /* §3.2 */ }
}
```

### 3.2 Voorbeeld

Fictieve gegevens.

```jsonc
{
  "kop": {
    "id": "6f1d2c3a-0000-4000-8000-000000000001",
    "voornaam": "Robin",
    "achternaam": "",
    "foto": null,
    "opgesteldOp": "2026-12-16",
    "evaluatieOp": "2027-06-16",
    "opgesteldDoor": "Team Vlinder"
  },
  "view": "bord",
  "fasen": [
    {
      "id": "6f1d2c3a-0000-4000-8000-000000000010",
      "naam": "Groen", "toon": "groen", "omschrijving": "Rustig",
      "signalen": [ { "id": "6f1d2c3a-0000-4000-8000-000000000011", "html": "<p>Neuriet tijdens het eten</p>" } ],
      "doen": [ { "id": "6f1d2c3a-0000-4000-8000-000000000012", "html": "<p>Laat Robin <strong>zelf</strong> kiezen:</p><ul><li><p>wandelen</p></li><li><p>muziek</p></li></ul>" } ],
      "nietDoen": [], "triggers": []
    },
    { "id": "…", "naam": "Oranje", "toon": "oranje", "omschrijving": "Spanning", "signalen": [], "doen": [], "nietDoen": [], "triggers": [] },
    { "id": "…", "naam": "Rood", "toon": "rood", "omschrijving": "Crisis", "signalen": [], "doen": [], "nietDoen": [], "triggers": [] }
  ],
  "contacten": [
    {
      "id": "6f1d2c3a-0000-4000-8000-000000000020",
      "rol": "Coördinator van wacht", "naam": "", "telefoon": "+32 000 00 00 00",
      "wanneer": "Als de time-out niet helpt", "faseIds": ["…id van rood…"]
    }
  ]
}
```

### 3.3 Velden

"Tekens" = Unicode-codepunten na NFC. Elke string mag geen besturingstekens bevatten (U+0000–U+001F en U+007F), behalve `\n` in `omschrijving` en `wanneer`. In `item.html` is ook `\n` niet toegelaten: een regelbreuk is daar `<br>` of een nieuwe `<p>`.

| Pad | Type | Verplicht | Editorlimiet | Schemalimiet | Regels |
|---|---|---|---|---|---|
| `kop` | object | ja | | | |
| `kop.id` | UUID | ja | | | Doel voor opmerkingen (`nodeId`) op de plankop. |
| `kop.voornaam` | string | ja | 60 | 60 | Mag leeg. |
| `kop.achternaam` | string | nee (standaard `""`) | 80 | 80 | |
| `kop.foto` | string of `null` | nee (standaard `null`) | | 1 afbeelding | Alleen `data:image/(png\|jpeg\|webp);base64,…`, verkleind tot 1600 px (ADR-0003 punt 6). Geen URL, geen SVG, geen gif. |
| `kop.opgesteldOp`, `kop.evaluatieOp` | string of `null` | nee (standaard `null`) | | | `^\d{4}-\d{2}-\d{2}$`, een bestaande kalenderdatum. Geen tijd, geen tijdzone. |
| `kop.opgesteldDoor` | string | nee (standaard `""`) | 120 | 120 | |
| `view` | string | nee | | | De gekozen weergave: exact `bord` of `leesversie` (`enum`). Ontbreekt het, dan geldt `bord`. De app schrijft het veld pas als iemand een weergave kiest. Een lezer laat elke andere waarde (onbekend, `null`, een getal, hoofdletters zoals `"Bord"`) weg vóór de schemacontrole, zonder log of melding: het bestand opent en toont het bord. Zoals `view` in Gezinsplan (`bestandsformaat.md` §3.1, B-56). §6.1. |
| `fasen[]` | array van fase | ja | 1 tot 6 | **1 tot 12** | Volgorde = volgorde van de fasen. |
| `fase.id` | UUID | ja | | | Uniek in het hele bestand. |
| `fase.naam` | string | ja | 1 tot 40 | 0 tot 40 | Een lege naam is geldig; de app toont dan "Fase n". |
| `fase.toon` | string | ja | | | `enum`: `groen`, `oranje`, `rood`, `blauw`, `paars`, `grijs`. |
| `fase.omschrijving` | string | nee (standaard `""`) | 200 | 200 | |
| `fase.signalen[]`, `.doen[]`, `.nietDoen[]`, `.triggers[]` | array van item | ja | 0 tot 20 | **0 tot 40** | |
| `item.id` | UUID | ja | | | Uniek in het hele bestand. |
| `item.html` | string | ja | **300 zichtbare tekens** en 600 tekens in totaal | **600 tekens in totaal** | HTML uit de subset van §3.3.1. Mag leeg (`""` of `<p></p>`; de editor ruimt lege items op bij het verlaten van het veld; de lezer aanvaardt ze). |
| `contacten[]` | array van contactpersoon | ja | 0 tot 20 | **0 tot 40** | |
| `contact.id` | UUID | ja | | | Uniek in het hele bestand. |
| `contact.rol` | string | ja | 80 | 80 | Mag leeg. |
| `contact.naam` | string | nee (standaard `""`) | 80 | 80 | |
| `contact.telefoon` | string | nee (standaard `""`) | 30 | 30 | `^[+0-9 ()./-]*$`. Geen letters, dus ook geen `javascript:` of `tel:`. |
| `contact.wanneer` | string | nee (standaard `""`) | 200 | 200 | |
| `contact.faseIds[]` | array van UUID | ja | | 0 tot 12, uniek | Een ID die naar geen fase verwijst (verweesd), is geldig: de lezer aanvaardt hem, de weergave negeert hem, en een gewoon bewaren schrijft hem ongewijzigd terug. Alleen het resultaat van een samenvoeging ruimt hem op (§4.2 regel C3). |

Waarom twee limieten: samenvoegen maakt een unie. Twee geldige versies met elk 20 items in dezelfde lijst kunnen samen 40 geven, en 6 + 6 nieuwe fasen samen 12. Het schema aanvaardt dat, zodat samenvoegen nooit een ongeldig bestand oplevert en er geen aparte "te veel"-conflicten nodig zijn. De editor laat pas opnieuw toevoegen als het aantal onder de editorlimiet zakt, en zegt dat zichtbaar. Tekstlimieten zijn in beide gelijk (samenvoegen plakt nooit teksten aan elkaar), met één uitzondering: bij `item.html` is de limiet van 300 **zichtbare** tekens alleen een editorlimiet.

#### 3.3.1 De HTML van een item

**Toegelaten subset.** Alleen deze elementen, **zonder enig attribuut** (geen `class`, `style`, `href`, `id`, `data-*`, geen event-handlers):

| Element | Waar |
|---|---|
| `p` | Bovenaan in het item, of als enig kind-type van `li`. |
| `br` | In een `p`. |
| `strong`, `em` | In een `p`, ook in elkaar (vet en cursief samen). |
| `ul` | Bovenaan in het item. Niet in een `li`: één niveau. |
| `li` | Alleen in een `ul`, met alleen `p` als kinderen. |

Dat is precies wat de beperkte tiptap-editor (§2.3) schrijft: `<p>…</p>`, `<ul><li><p>…</p></li></ul>`.

**De sanitizer** (DOMPurify, dezelfde bibliotheek en aanpak als `apps/gezinsplan/src/sanitize.ts`, na de verhuizing naar `packages/` van §3.10) krijgt een eigen, strengere configuratie, het profiel `beperkt`:

- `ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'ul', 'li']`, `ALLOWED_ATTR: []`. Elk attribuut valt weg, ook `href` en `src`: een item kan dus nooit een URL bevatten en de browser haalt bij het tonen nooit iets op (ADR-0001).
- Andere tags vallen weg, **hun tekst blijft** (DOMPurify `KEEP_CONTENT`). `b` en `i` worden dus niet omgezet: de tekst blijft, het vet niet. De editor en de Word-import schrijven zelf altijd `strong` en `em`. De inhoud van `script`, `style`, `template` en dergelijke valt helemaal weg (DOMPurify `FORBID_CONTENTS`).
- **Structuur na het filteren** (een hook na DOMPurify, zonder eigen HTML-parser): een `ul` in een `li` wordt platgemaakt (de `li`'s ervan komen als `p` in de bovenliggende `li`); losse tekst of `strong`/`em` bovenaan of rechtstreeks in een `li` komt in een `p`; een `li` buiten een `ul` wordt een `p`; een lege `ul` valt weg.
- De sanitizer draait bij **elke** lezing van een bestand of import, bij elk plakken, en opnieuw vlak vóór het renderen (verdediging in de diepte, zoals Gezinsplan). Hij logt niets en geeft geen inhoud terug in een fout.

**Lezen en schrijven.**

1. Lezen, per item: is `html` geen string, langer dan 600 tekens of met een besturingsteken, dan is het bestand `ongeldig` (zoals elke andere schending van §3.3).
2. Daarna gaat `html` door de sanitizer. Verandert de sanitizer iets (een tag of attribuut buiten de subset), dan gebruikt de app de gesaneerde versie, **zonder melding en zonder log**, zoals Gezinsplan. Het bestand zelf verandert pas bij het volgende bewaren. Samen met het wegvallen van een onbekende `view` is dit de enige stille correctie in deze spec (§3.9): weigeren zou een plan onbruikbaar maken om een opmaak die de app toch niet toont, en wat weggaat is opmaak, geen tekst.
3. Een bestand dat al in de subset zit, gaat ongewijzigd door de sanitizer, dus de round-trip blijft byte-gelijk (§11.2 punt 2).
4. De app schrijft altijd de vorm die de editor of de sanitizer gaf, nooit eigen samengestelde HTML-strings.

**Zichtbare tekst en de limiet van 300.** De zichtbare tekst is de `textContent` van de gesaneerde HTML, in NFC, geteld in codepunten. Grenzen tussen alinea's en lijstpunten en een `<br>` tellen **niet** mee. Een `&amp;` in de HTML telt als één zichtbaar teken `&`. Waarom alleen in de editor: JSON Schema (en dus Ajv) kan geen zichtbare tekst tellen, en een lezer die het anders doet dan het schema, breekt §11.2 punt 1. Het schema begrenst daarom alleen de totale lengte (600 tekens), wat de grootte begrenst (§3.4). Een bestand van buiten de app met meer dan 300 zichtbare tekens in een item is dus geldig; de editor toont het, laat het inkorten en laat niets meer toevoegen zolang het erboven zit.

**Waarom 600 tekens in totaal.** 300 zichtbare tekens plus ruimte voor opmaak: een opsomming van tien punten kost ongeveer 170 tekens aan tags, vijf vette stukken ongeveer 85. Komt een item in de editor toch boven 600 (veel losse opmaak), dan weigert de editor de wijziging met een melding ("Dit item heeft te veel opmaak. Haal wat vet of cursief weg."). Gemeten, zie §3.4.

### 3.4 Grootte (B-19, B-35)

De schatting hangt af van welke limiet je neemt. Gemeten (een script dat een volledig gevuld plan opbouwt) zonder foto, `history` en `comments`, met elke tekst op zijn maximum en `faseIds` van elke contactpersoon vol, geschreven zoals `bestandsformaat.md` §1 voorschrijft (`JSON.stringify(…, null, 2)`, UTF-8):

| Limiet | Wat | Alleen ASCII | Tekst met `é` (2 bytes) | Tekst met emoji (4 bytes) |
|---|---|---|---|---|
| **Editorlimiet** | 6 fasen, 20 items per lijst (480 items), elk 300 zichtbare tekens plus 300 tekens opmaak, 20 contactpersonen | ± 0,36 MB | ± 0,50 MB | ± 0,79 MB |
| **Schemalimiet** | 12 fasen, 40 items per lijst (1920 items), elk 600 tekens die bijna allemaal zichtbaar zijn, 40 contactpersonen | ± 1,4 MB | ± 2,6 MB | ± 4,8 MB |

- Een plan dat iemand in de editor maakte, blijft dus met gewone tekst onder ongeveer 0,5 MB. Een plan aan de schemalimieten kan alleen ontstaan na samenvoegen of buiten de app, en gaat in het slechtste geval tot ongeveer 4,8 MB.
- Versleuteld komt daar ongeveer een derde bij (base64 van de ciphertext): aan de schemalimiet met gewone tekst ongeveer 1,9 MB (ASCII) tot 3,4 MB (`é`), met alleen emoji ongeveer 6,4 MB.
- `history` en `comments` groeien los van de limieten van §3.3 en zitten niet in deze schatting.
- Alleen dat laatste, kunstmatige geval (schemalimieten, alleen emoji, versleuteld) haalt de waarschuwingsdrempel van 5 MB en krijgt dan de melding `groot`, geen weigering. Een test of fixture mag dus geen grootte-assertie van 0,5 MB zetten op `geldig/` "12 fasen en 40 items"; de verwachting voor die fixture (ASCII) is "onder 5 MB, geen melding `groot`".
- Tegenover platte tekst van 300 tekens (de vorige versie van deze spec) verdubbelt de schemalimiet per item ongeveer. Dat is de prijs van de opmaak.

De drempels uit `bestandsformaat.md` §6 gelden ongewijzigd: waarschuwing vanaf 5 MB, geen nieuwe foto boven 10 MB, weigeren boven 30 MB (`te-groot`).

### 3.5 Onbekende velden (ADR-0003 punt 5, ADR-0016)

- **Onversleuteld:** onbekende velden op elk niveau (envelop, payload, `kop`, fase, item, contactpersoon) blijven ongewijzigd behouden, worden niet getoond, niet geïnterpreteerd en niet gelogd. Uitzondering: bij een sjabloon (bewaren als sjabloon en een plan maken uit een sjabloon) gaan ze niet mee, §3.8 S1 en S2.
- **Versleuteld:** onbekende envelopvelden gaan mee in de ciphertext (`extra`); onbekende velden naast de ciphertext laten we bij het lezen weg (ADR-0016). Onbekende velden in de payload zitten sowieso in de ciphertext. Uitzondering, net als bij onversleuteld: bij een sjabloon gaan ze niet mee, ook niet de velden in `extra` en niet de onbekende velden in de ontsleutelde payload (§3.8 S1 en S2). Een sjabloon mag versleuteld zijn; S1 en S2 gelden dan na het ontsleutelen op precies dezelfde manier.
- Het schema zet nergens `additionalProperties: false`.

### 3.6 Leesbaar of ciphertext, per veld (ADR-0012)

| Veld | Onversleuteld bestand | Versleuteld bestand (wachtwoordzin) | Lokale opslag (IndexedDB) |
|---|---|---|---|
| `formatVersion`, `app`, `schemaVersion`, `kind`, `id`, `createdAt`, `updatedAt`, `encryption` | leesbaar | **leesbaar**, gebonden als AAD | versleuteld met de toestelsleutel (ADR-0004); `updatedAt` volgens `versleuteling.md` §1.2 |
| `history`, `comments`, `lock` | leesbaar | ciphertext (in de envelop leeg) | versleuteld |
| `payload.kop.*` (voornaam, achternaam, foto, data, opgesteld door) | leesbaar | ciphertext | versleuteld |
| `payload.fasen[]` (namen, tonen, omschrijving, alle items) | leesbaar | ciphertext | versleuteld |
| `payload.contacten[]` (rol, naam, telefoon, wanneer, faseIds) | leesbaar | ciphertext | versleuteld |
| `payload.view` | leesbaar | ciphertext | versleuteld |
| Onbekende velden | leesbaar | ciphertext (ADR-0016) | versleuteld |

Let op: `app: "signaleringsplan"` blijft leesbaar. Wie het bestand ziet, weet dus dat het een signaleringsplan is. Dat volgt uit ADR-0012 (aanvaard) en hoort in de DPIA (#191). Daarom komt bij een versleuteld bestand de voornaam **nergens** leesbaar naast de ciphertext: niet in de standaardbestandsnaam en niet in de SharePoint-metadata (§5.1, regels P1 en P2). Anders zegt de combinatie "naam + signaleringsplan" zonder wachtwoordzin al dat voor die cliënt een crisisplan bestaat.

### 3.7 Migratie

- `migrate(fromVersion, payload)` via `runMigrations` uit `@binnenzak/core` met een lege stappentabel: versie 1 is de enige. `schemaVersion` > 1 opent **alleen-lezen** met de melding van `nieuwere-payload` (ADR-0003 punt 4).
- Er is geen import van een vroeger formaat. De Word-import (§8.2) is geen migratie.

### 3.8 Sjablonen (`kind: "template"`, B-18, B-64)

Zoals `bestandsformaat.md` §2.4, met één aanvulling: bij het maken van een plan uit een sjabloon krijgen **alle** ID's in de payload een nieuwe UUID (`kop`, fasen, items, contactpersonen), en worden de `faseIds` van de contactpersonen mee omgezet. Zo delen twee plannen uit hetzelfde sjabloon geen ID's.

**Een sjabloon bevat geen gegevens van een cliënt of een derde.** Waarom: een sjabloon van de organisatie staat in een gedeelde SharePoint-map (B-18) en elk plan dat eruit gemaakt wordt, erft wat erin staat. Een naam of gsm-nummer in een sjabloon verspreidt zich zo over de hele organisatie (dataminimalisatie, ADR-0001). Dat wordt afgedwongen op twee plaatsen, niet alleen beloofd:

- **S1. Schrijver ("Bewaren als sjabloon", `kind: "template"`).** De app bouwt het sjabloon als een **nieuw document** (nieuwe envelop-`id`, nieuwe payload-ID's zoals hierboven), uit alleen de bekende velden van §3.3, en zet deze velden op hun lege waarde:
  - `kop.voornaam` → `""`, `kop.achternaam` → `""`, `kop.foto` → `null`, `kop.opgesteldOp` → `null`, `kop.evaluatieOp` → `null`, `kop.opgesteldDoor` → `""`;
  - per contactpersoon `naam` → `""` en `telefoon` → `""` (`rol`, `wanneer` en `faseIds` blijven: "Coördinator van wacht" is bruikbaar in een sjabloon);
  - `history`, `comments` → `[]`, `lock` → `null`;
  - **onbekende velden** gaan **niet** mee: niet in de payload (op elk niveau) en niet op het niveau van de envelop. Dat geldt ook voor de onbekende envelopvelden die een versleuteld plan in `extra` meedraagt (ADR-0016): het sjabloon krijgt geen `extra`, ook niet als het zelf versleuteld bewaard wordt. Het sjabloon krijgt alleen de envelopvelden van `bestandsformaat.md` §2 en, als het versleuteld is, die van `versleuteling.md` §5.1. De app kan ze niet tonen, dus de begeleider kan niet nakijken of er persoonsgegevens in staan. Dit is geen gewoon bewaren van hetzelfde document (ADR-0003 punt 5 blijft voor het plan zelf gelden), maar het maken van een nieuw, afgeleid document, zoals een Word-export. Zie §12.
  - Vóór het bewaren toont de app een bevestiging met de vaste tekst: "Naam, foto, data en namen en nummers van contactpersonen gaan niet mee in het sjabloon. Kijk de signalen en afspraken na op namen." De tekst van de items, fasen en `wanneer` kan de app niet automatisch opschonen (restrisico, §13.3).
- **S2. Lezer (plan uit een sjabloon).** Een sjabloon kan ook buiten de app gemaakt of aangepast zijn. Bij het maken van een plan uit een bestand met `kind: "template"` zet de app dezelfde velden van S1 op hun lege waarde, **vóór** de gebruiker iets ziet. Was er minstens één niet leeg, dan meldt de app (zonder de waarden te tonen of te loggen): "Dit sjabloon bevatte persoonsgegevens. Die zijn niet overgenomen." Het sjabloonbestand zelf verandert niet (de app schrijft er niet naar).
  - **Onbekende velden** in het sjabloon gaan **niet** mee naar het nieuwe plan: niet in de payload (op elk niveau: payload, `kop`, fase, item, contactpersoon) en niet in de envelop. "Envelop" omvat bij een versleuteld sjabloon ook de onbekende envelopvelden die na het ontsleutelen uit `extra` komen (ADR-0016): het nieuwe plan neemt `extra` niet over. Het nieuwe plan wordt, net als bij S1, opgebouwd uit alleen de bekende velden van §3.3. Dit is een aanvulling op `bestandsformaat.md` §2.4 ("de payload en onbekende velden blijven"), die voor Signaleringsplan niet geldt. Waarom: een sjabloon met `schemaVersion` 1 kan geen onbekende velden van een nieuwere versie bevatten die de app nodig heeft (een sjabloon met `schemaVersion` > 1 geeft `nieuwere-payload`, §9, en daaruit maakt de app **geen** plan). Een onbekend veld in een sjabloon van versie 1 komt dus van een bewerking buiten de app (teksteditor, script) in een gedeelde map (B-18). De app toont onbekende velden niet (§3.5), dus geen begeleider kan zien of er een naam of nummer in staat, en ADR-0003 punt 5 zou het bij elk bewaren van het plan opnieuw meenemen, naar de map van elke cliënt die een plan uit dat sjabloon krijgt. Weglaten is de enige plek waar dat nog tegen te houden is (dataminimalisatie, ADR-0001, B-18, B-22). Zie §12.
  - Was er minstens één onbekend veld, dan meldt de app (zonder namen of waarden van die velden te tonen of te loggen; het diagnoserapport bevat hoogstens het aantal, B-16): "Dit sjabloon bevatte gegevens die Signaleringsplan niet kent. Die zijn niet overgenomen." Beide meldingen kunnen samen verschijnen.
- Een sjabloon met niet-lege persoonsvelden is **geen** `ongeldig` bestand: weigeren zou een organisatie met zo'n sjabloon blokkeren, terwijl S2 het risico al wegneemt.

### 3.9 Schema en waar de code komt

- `packages/core/schema/signaleringsplan/payload.v1.schema.json` (JSON Schema 2020-12, `$id` `urn:binnenzak:schema:signaleringsplan:payload:v1`, `$comment` met `CC-BY-4.0`).
- Runtime-validatie handgeschreven in TypeScript in de app (`apps/signaleringsplan/src/format/`), zoals Gezinsplan; Ajv alleen in tests (`bestandsformaat.md` §8 punt 2).
- Een bestand dat het schema van §3.3 schendt, wordt geweigerd met `ongeldig` (geen stille correctie), behalve de toleranties die §3.3 noemt (lege naam, leeg item, verweesde `faseIds`, dubbele toon, een onbekende `view` die wegvalt) en de sanitizer op `item.html` (§3.3.1 punt 2).

### 3.10 Sanitizer en editor in `packages/` (B-61)

De sanitizer en de editor van Gezinsplan staan nu in `apps/gezinsplan/src/sanitize.ts` en `apps/gezinsplan/src/components/RichText.tsx`/`richTextExtensions.ts`. B-61 verbiedt gekopieerde code tussen apps. Daarom, vóór #180:

- **Sanitizer** naar `packages/ui/src/richtext/sanitize.ts` (of een nieuw pakket `packages/richtext`, te kiezen in dat issue), met twee profielen: `gezinsplan` (de huidige configuratie, ongewijzigd) en `beperkt` (§3.3.1). Eén DOMPurify-instantie per profiel, zodat de hooks elkaar niet raken. Gezinsplan importeert daarna uit het pakket; `sanitize.test.ts` verhuist mee en moet ongewijzigd groen blijven.
- **Editor:** de gedeelde basis (de tiptap-opbouw, de plak-hook die door de sanitizer gaat, de toolbar-knoppen) naar hetzelfde pakket. Gezinsplan voegt er zijn tabellen, afbeeldingen en QR aan toe; Signaleringsplan gebruikt alleen `Document`, `Paragraph`, `Text`, `HardBreak`, `Bold`, `Italic`, `BulletList`, `ListItem` (met `content: 'paragraph+'`, dus geen geneste lijst) en `UndoRedo`.
- `dompurify` en de `@tiptap/*`-pakketten verhuizen met dezelfde versies naar het pakket. Dat is **geen nieuwe dependency** in de repo, wel een nieuwe dependency van dat pakket; de PR vermeldt dat.
- Of dit een eigen issue wordt of de eerste stap van #180, beslist wie de issues plant (§13.2).

## 4. Stabiele ID's en samenvoegen (ADR-0003 punt 3, ADR-0006)

### 4.1 ID's

- `kop`, elke fase, elk item en elke contactpersoon heeft een UUID uit `crypto.randomUUID()`. Een ID verandert nooit: niet bij bewerken, herordenen, verplaatsen naar een andere lijst of fase, bewaren, versleutelen of exporteren naar `.binnenzak`.
- Nieuwe ID's komen er alleen bij: een nieuw onderdeel, een plan uit een sjabloon (§3.8), een Word-import (§8.2) en "Kopie voor iemand buiten het team" (`withoutCollaboration`: nieuwe envelop-`id`; de payload-ID's blijven).
- Een ID wordt nooit hergebruikt. Een verwijderd item komt niet terug met dezelfde ID.
- Een bestand met een dubbele ID is `ongeldig`.

### 4.2 Regels per veld

Het scherm en de drieweg-vergelijking zijn van **#23**; deze app levert alleen de regels hieronder. Er komt geen tweede samenvoegscherm. `history` en `comments` voegen samen met `mergeCollaboration` uit `packages/core/src/collaboration.ts`; `lock` volgt #23.

Algemene regels, voor elk veld met een stabiele ID:

- **A1.** Alleen één kant wijzigde het veld tegenover de basis: die kant wint, automatisch.
- **A2.** Beide kanten kwamen op dezelfde waarde uit: geen conflict.
- **A3.** Beide kanten wijzigden het verschillend: **conflict**, de gebruiker kiest "mijn versie" of "de andere versie". Nooit "de recentste wint": er komt geen tijdstempel per veld. Enige uitzondering: `view`, dat geen inhoud is (regel W hieronder).
- **A4.** Geen gemeenschappelijke basis: elk verschil is een conflict, ook "staat alleen aan één kant" (dan: behouden of weglaten).
- **A5.** Verschillende velden van hetzelfde onderdeel zijn verschillende waarden: een tekstwijziging aan de ene kant en een verplaatsing aan de andere is geen conflict.

| Veld of lijst | Regel |
|---|---|
| `kop.voornaam`, `.achternaam`, `.opgesteldOp`, `.evaluatieOp`, `.opgesteldDoor` | Elk een eigen scalair: A1 tot A3. |
| `kop.foto` | Scalair, vergeleken op de volledige string. Bij een conflict toont het scherm beide foto's klein. "Geen foto" is ook een waarde. |
| `fase.naam`, `fase.toon`, `fase.omschrijving` | Elk een scalair: A1 tot A3. |
| `fasen[]` (bestaan) | **F1.** Nieuw aan één kant: toegevoegd. Nieuw aan beide kanten (andere ID's): beide toegevoegd, ook als dat meer dan 6 fasen of een dubbele toon geeft (§2.2, §3.3). **F2.** Verwijderd aan één kant en aan de andere kant niets gewijzigd in de fase, haar items of verwijzende contactpersonen: verwijderd. **F3.** Verwijderd aan één kant, en aan de andere kant iets gewijzigd in de fase of in een van haar items (ook een item toegevoegd of erin geplaatst): **conflict** "Fase behouden met de wijzigingen" of "Fase verwijderen". Aanvulling (B-68): §4.5. |
| `fasen[]` (volgorde) | **V1.** Alleen één kant wijzigde de onderlinge volgorde van de fasen die beide kanten nog hebben: die volgorde. **V2.** Beide kanten verschillend: **conflict** "volgorde van mij" of "volgorde van de andere", één keuze voor de lijst. **V3.** Nieuwe fasen komen na de fase die er in hun eigen versie vóór stond, of vooraan als er geen is. |
| Items (bestaan) | Zoals F1 tot F3 per item: toegevoegd, verwijderd, of **conflict** bij "verwijderd tegenover gewijzigd" (wijzigen = `html` gewijzigd, ook alleen de opmaak, of verplaatst). |
| `item.html` | Scalair: A1 tot A3, vergeleken op de string **na** de sanitizer (§3.3.1). Geen samenvoegen binnen een item, ook niet "tekst van de ene kant, opmaak van de andere". Een wijziging van alleen de opmaak (een woord vet gezet) is een wijziging: aan één kant A1, aan beide kanten verschillend een conflict, ook als de zichtbare tekst gelijk is. Het samenvoegscherm toont beide versies **met** hun opmaak (gesaneerd gerenderd, nooit als ruwe HTML) en zegt erbij als alleen de opmaak verschilt ("Zelfde tekst, andere opmaak"). Twee strings die alleen in serialisatie verschillen maar hetzelfde tonen, zijn een conflict; dat gebeurt in de praktijk niet, omdat beide kanten door dezelfde editor en sanitizer gaan. |
| Item (plaats) | De plaats van een item is het paar (fase-ID, lijst). Verplaatst aan één kant: A1. Naar verschillende plaatsen aan beide kanten: **conflict** "plaats". Staat de doelfase na samenvoegen niet meer, dan is dat een F3-conflict op die fase. |
| Items (volgorde binnen een lijst) | V1 tot V3, per lijst. |
| `contacten[]` (bestaan, volgorde) | Zoals fasen en items: F1 tot F3 en V1 tot V3. |
| `contact.rol`, `.naam`, `.telefoon`, `.wanneer` | Elk een scalair: A1 tot A3. Rol en telefoon zijn aparte waarden. |
| `contact.faseIds` | Een verzameling, per element drieweg: toegevoegd aan één kant → erbij; weggehaald aan één kant → weg. Nooit een conflict. **C3.** Verwijst een ID in het **resultaat van een samenvoeging** naar geen fase meer, dan laat de samenvoegfunctie hem weg uit dat resultaat. C3 geldt **alleen** bij samenvoegen, niet bij een gewoon bewaren: de schrijver ruimt nooit zelf op. Waarom: een gewoon bewaren moet byte-gelijk terugschrijven wat het las (§11.2 punt 2, ADR-0003 punt 5), en een verweesde ID is onschuldig (§3.3). |
| Onbekende velden op een onderdeel | Die van mijn versie blijven; onbekende sleutels die alleen de andere versie heeft, komen erbij. Een onbekende sleutel met een andere waarde aan beide kanten: mijn versie, zonder conflictvraag (de app mag onbekende velden niet tonen, §3.5). |
| `view` | **W.** Scalair, **de recentste keuze wint**, nooit een conflictvraag, ook niet bij A4 (beslist door de PO, §13.1 vraag 6, zoals B-56). Er is geen tijdstempel per veld, dus "recentste" is: wijzigde maar één kant `view` tegenover de basis, dan die kant (A1); wijzigden beide kanten het verschillend, of is er geen basis, dan de kant met de latere envelop-`updatedAt`; bij gelijke `updatedAt` mijn versie. Een ontbrekend `view` telt als `bord`. Het samenvoegscherm toont de uitkomst niet als conflict en niet in het overzicht van automatisch overgenomen wijzigingen per fase (§4.3). |
| `history`, `comments` | `mergeCollaboration` (collaboration.ts). Een opmerking waarvan het onderdeel na samenvoegen weg is, wordt een wees (`orphanComments`), zoals in Gezinsplan. |

### 4.3 Conflicten in fasen en contactpersonen: nooit automatisch

Het issue vraagt dat een conflict in de fase rood nooit automatisch opgelost wordt. Met vrije fasen (B-62) kan "rood" hernoemd, van toon veranderd of verwijderd zijn. Daarom geldt de regel **voor elke fase en voor de contactpersonen** (beslist door de PO op 2026-12-16, §13.1 vraag 1):

1. Een conflict (A3, A4, F3, V2, plaats) in een fase, een item (ook een conflict over alleen de opmaak) of een contactpersoon heeft **geen voorgeselecteerde keuze**.
2. Er is **geen bulkkeuze** ("alles van mij", "alles van de ander") die zulke conflicten meeneemt. Elk conflict vraagt een eigen keuze.
3. Het samenvoegen kan niet afgerond worden zolang een van die conflicten open staat. Annuleren kan altijd; dan verandert er niets.
4. Conflicten in de plankop mogen een voorselectie ("mijn versie") en een bulkkeuze hebben, zoals #23 die voor andere apps voorziet.
5. Er is **geen** voorselectie op basis van de toon. Ook een fase met toon `rood` krijgt geen strengere of lossere behandeling dan een andere fase: de regel is overal dezelfde.

Een eenzijdige wijziging (A1) is geen conflict en wordt ook in deze onderdelen automatisch overgenomen, zoals ADR-0006 voorschrijft. Het samenvoegscherm toont wel een overzicht van wat automatisch overgenomen werd per fase, zodat de begeleider het kan nalezen. Of dat overzicht een aparte bevestiging vraagt, is een vraag voor #23 (§13.3).

### 4.4 Uitgewerkte voorbeelden

De basis heeft telkens fasen G (groen), O (oranje), R (rood). "A" is mijn versie, "B" de andere.

| # | Basis | A | B | Uitkomst |
|---|---|---|---|---|
| 1 | R.doen = [i1 "Geef ruimte"] | i1 → "Geef ruimte, blijf in de buurt" | R.doen + i2 "Bel de coördinator" | Automatisch: R.doen = [i1 "Geef ruimte, blijf in de buurt", i2 "Bel de coördinator"]. Verschillende onderdelen (A1, F1). |
| 2 | R.doen = [i1 "Geef ruimte"] | i1 → "Geef ruimte (2 m)" | i1 → "Laat niet alleen" | **Conflict** op i1.tekst, zonder voorselectie (§4.3). Samenvoegen wacht op een keuze. |
| 3 | O.signalen = [i3 "Wordt stil"] | i3 verwijderd | i3 → "Wordt stil en trekt zich terug" | **Conflict** F3 op i3: "Behouden met wijziging" of "Verwijderen", zonder voorselectie. |
| 4 | contact c1: telefoon "+32 000 11 11 11", rol "Mama" | c1.telefoon → "+32 000 22 22 22" | c1.rol → "Moeder" | Automatisch: c1 = rol "Moeder", telefoon "+32 000 22 22 22" (A5). |
| 5 | fasen [G, O, R] | fase R hernoemd naar "Crisis" | fase R verwijderd | **Conflict** F3 op R: "Fase behouden met de wijzigingen" of "Fase verwijderen". |
| 6 | fasen [G, O, R], c1.faseIds = [R] | nieuwe fase P (paars) "Herstel" na R; c1.faseIds = [R, P] | O en R van plaats gewisseld: [G, R, O] | Automatisch: fasen [G, R, P, O] en c1.faseIds = [R, P]. Uitleg onder de tabel. |
| 7 | G.naam "Groen" | G.naam → "Goed" | G.naam → "Goed" | Geen conflict (A2). |
| 8 | geen basis (bestand van buitenaf) | i5 in R.doen | i5 ontbreekt | **Conflict** A4: "Behouden" of "Weglaten", zonder voorselectie. |
| 9 | `kop.evaluatieOp` "2027-06-01" | "2027-05-01" | "2027-07-01" | **Conflict** in de plankop, "mijn versie" voorgeselecteerd (§4.3 punt 4). |
| 10 | R.nietDoen = [i6 `<p>Niet aanraken</p>`] | i6 → `<p><strong>Niet</strong> aanraken</p>` | i6 → `<p>Niet aanraken, ook niet op de schouder</p>` | **Conflict** op i6.html, zonder voorselectie (§4.3). Het scherm toont beide versies met opmaak. Geen samenvoegen van "vet van A" en "tekst van B". |
| 11 | R.nietDoen = [i6 `<p>Niet aanraken</p>`] | i6 → `<p><strong>Niet</strong> aanraken</p>` | i6 → `<p><em>Niet</em> aanraken</p>` | **Conflict** op i6.html ("Zelfde tekst, andere opmaak"), zonder voorselectie. |
| 12 | `view` ontbreekt (= bord) | `view` → `leesversie`, `updatedAt` 10:00 | `view` ongewijzigd, een item gewijzigd, `updatedAt` 11:00 | Automatisch: `view` = `leesversie`. Alleen A wijzigde de weergave (A1); de latere `updatedAt` van B speelt geen rol. |
| 13 | geen basis | `view` = `leesversie`, `updatedAt` 10:00 | `view` = `bord`, `updatedAt` 11:00 | Automatisch: `view` = `bord` (W, latere `updatedAt`). Geen conflictvraag, ook al is er geen basis. |

Voorbeeld 6 in detail: B wisselde de volgorde, A niet, dus de volgorde van B geldt voor G, O, R (V1): [G, R, O]. P stond in A direct na R, dus komt P direct na R (V3): **[G, R, P, O]**.

Met maar twee waarden voor `view` kunnen beide kanten het alleen "verschillend" wijzigen als er geen basis is (voorbeeld 13). Met een basis is het altijd A1 of A2.

### 4.5 Aanvulling: fasen verwijderen (B-68)

Beslist door de PO op 2026-12-17 ([B-68](beslissingen.md)). Deze regels vullen F2 en F3 van §4.2 aan; ze veranderen niets aan §4.3.

1. **F2 alleen als de andere kant niets aan de fase raakte.** Een fase die de ene kant verwijderde, verdwijnt alleen automatisch als de andere kant er tegenover de basis niets aan veranderde. Elk verschil telt: een veld van de fase, de volgorde van haar items, een item toegevoegd, gewijzigd, verwijderd of eruit gehaald, een onbekend veld op de fase of op een item, en een contactpersoon die naar de fase verwijst en nieuw of gewijzigd is (ook als hij de fase pas aan zijn `faseIds` kreeg). Elk van die gevallen is een F3-conflict. Waarom zo ruim: te ruim kost een extra vraag, te krap verwijdert stil werk van een collega in een crisisplan.
2. **"Fase verwijderen" laat geen item verdwijnen dat de andere kant elders zette.** Bij een F3-conflict op een fase blijft een item dat de andere kant naar een andere fase verplaatste, daar staan, wat de keuze over de fase ook is. Dat geldt in beide richtingen:
   - De ene kant verwijdert fase O, de andere verplaatst een item uit O naar R: het item blijft in R. Het krijgt geen eigen conflict, want niemand verwijderde het item zelf; de verplaatsing staat in het overzicht van wat automatisch overgenomen werd. "Fase behouden" neemt O over zoals de bewarende kant ze had, dus zonder dat item.
   - De ene kant verplaatst een item naar fase R, de andere verwijdert R: bij "Fase verwijderen" gaat het item naar zijn plaats aan de andere kant.
   - Verwijderde de andere kant het item zelf (en hield ze de fase), dan blijft het een gewone F3 op het item.
3. **F2 aan beide kanten, zodat er geen fase overblijft.** Verwijdert elke kant een andere fase, en raakte geen van beide de fase die hij hield (punt 1), dan zou F2 elke fase verwijderen. Dat is geen fout maar een **conflict "Welke fase blijft?"**: "de fasen van mij" of "de fasen van de andere". Zoals elk faseconflict zonder voorselectie en zonder bulkkeuze (§4.3, B-66). De gekozen fase blijft met haar items zoals de bewarende kant ze had; C3 haalt de andere fase uit `faseIds`. Hield een kant meer dan één fase, dan blijven ze allemaal. Waarom één keuze per kant en niet per fase: zo kan de keuze nooit alle fasen weglaten.

Foutcodes van het samenvoegen (voor de meldingen van #23 en #177; nooit met inhoud):

| Code | Wanneer |
|---|---|
| `ongeldig` | Een versie haalt het schema van §3.3 niet, of heeft een dubbele ID. |
| `open-conflict` | Een conflict zonder voorselectie heeft nog geen keuze (§4.3 punt 3). |
| `ongeldige-keuze` | Een keuze past niet bij het conflict (bv. "behouden" bij een tekst). |
| `geen-fasen` | De keuzes laten geen fase over, bv. "Fase verwijderen" voor de enige fase die nog kon blijven terwijl de andere kant de rest verwijderde, of "Weglaten" voor elke fase zonder basis (A4). Voor de situatie van punt 3 is dit alleen verdediging in de diepte. Het scherm vraagt dan minstens één fase te behouden. |
| `boven-limiet` | Het resultaat komt boven een aantal-limiet van het schema (meer dan 12 fasen, 40 items in één lijst of 40 contactpersonen). Kan alleen als minstens één versie al boven de editorlimiet zat (buiten de editor of na een eerdere samenvoeging). Het voorstel meldt het al vóór het kiezen (`bovenLimiet`). **Restrisico:** de gebruiker kan het alleen oplossen door eerst in een van beide versies fasen, items of contactpersonen te verwijderen; er is geen keuze "inkorten" in het samenvoegscherm. |

Een ontbrekend optioneel veld en zijn standaardwaarde uit §3.3 (bv. `omschrijving` ontbreekt tegenover `""`) zijn bij het vergelijken dezelfde waarde: dat geeft geen conflict en geen regel in het overzicht. Bij F2 (punt 1) telt zo'n verschil wel als "geraakt": dat kost hooguit een extra vraag.

## 5. Privacy

### 5.1 Waar mag welk veld komen

"Ja" betekent: mag, onder de voorwaarde in de cel. Alles wat hier niet staat, mag nergens buiten het bestand en de lokale opslag van de app.

| Veld | Bestandsnaam (voorstel) | `document.title` | Recente documenten (B-30) | Diagnoserapport (B-16) | SharePoint-metadata (B-22, opt-in) | Log, foutmelding, geschiedenisregel | Standaardafdruk en poster (B-63) | Dossier-PDF, standaard (§5.3) |
|---|---|---|---|---|---|---|---|---|
| `kop.voornaam` | **Onversleuteld:** ja, als voorstel bij "Bewaren als" en bij PDF- en Word-export (beslist, §13.1 vraag 5), behalve in de modus `shared` (§5.4). **Versleuteld (`encryption` ≠ `null`): nee**, altijd de neutrale naam (P1) | Nee | Nee (getoond uit het document zelf, §4.3 van `startscherm.md`) | Nee | **Onversleuteld:** ja, als kolom "titel", alleen als de organisatie de metadata aanzet. **Versleuteld: nee** (P2) | Nee | Ja | Ja |
| `kop.achternaam` | Nee | Nee | Nee | Nee | Nee | Nee | Nee, alleen na keuze per afdruk | Ja, uit te vinken per export |
| `kop.foto` | Nee | Nee | Nee | Nee | Nee | Nee | Nee, alleen na keuze per afdruk | Nee, alleen na keuze per export |
| `kop.opgesteldOp`, `kop.evaluatieOp` | Nee | Nee | Nee | Nee | Nee *(zie §13.2, vraag 8)* | Nee | Ja | Ja |
| `kop.opgesteldDoor` | Nee | Nee | Nee | Nee | Nee | Nee | Ja | Ja |
| `view` | Nee | Nee | Nee | Nee | Nee | Nee | Bepaalt de vorm van de afdruk (§6.1), staat er niet als tekst op | Idem |
| `fase.naam`, `fase.toon`, `fase.omschrijving` | Nee | Nee | Nee | Nee | Nee | Nee | Ja | Ja |
| Items (alle lijsten) | Nee | Nee | Nee | Nee | Nee | Nee | Ja, met opmaak | Ja, met opmaak |
| `contact.rol`, `contact.wanneer` | Nee | Nee | Nee | Nee | Nee | Nee | Ja (beslist, §13.1 vraag 3) | Ja |
| `contact.naam`, `contact.telefoon` | Nee | Nee | Nee | Nee | Nee | Nee | Nee, alleen na keuze per afdruk | Ja, uit te vinken per export (beslist, §13.1 vraag 4) |
| ID's (UUID's) | Nee | Nee | Envelop-`id` als `key` (B-30) | Nee | Nee | Nee | Nee | Nee |
| `app` | Ja ("signaleringsplan" in de standaardnaam) | Ja ("Signaleringsplan") | Ja | Ja (de app-ID) | Ja, ook bij een versleuteld bestand (beslist, §13.1 vraag 11) | Ja | Nee | Nee |
| Aantallen (fasen, items, contactpersonen) | Nee | Nee | Nee | Nee | Nee | Nee | n.v.t. | n.v.t. |
| Namen van begeleiders (`by` in `history`, `comments`, `lock`) | Nee | Nee | Nee | Nee | Nee | Nee | Nee | Alleen in de voettekst, volgens B-57 |

Toelichting:

- **`document.title`** is altijd "Signaleringsplan · binnenzak". Waarom: de tabtitel komt in de browsergeschiedenis, en die wordt bij Chrome en Edge vaak gesynchroniseerd naar Google of Microsoft.
- **Bestandsnaam, onversleuteld:** de standaardnaam bij "Bewaren als" van een onversleuteld bestand en bij een PDF- of Word-export is `<voornaam>-signaleringsplan.binnenzak` (en `.pdf`, `.docx`), zoals Gezinsplan (`bestandsformaat.md` §8 punt 8), met dezelfde opschoning (`[^\p{L}\p{N}_-]+` → `-`). Een lege voornaam geeft `signaleringsplan`. De gebruiker kan de naam wijzigen. In de modus `shared` stelt de app nooit een voornaam voor, ook niet onversleuteld (§5.4). De PO koos dit op 2026-12-16 (§13.1 vraag 5) boven "nooit een naam in de bestandsnaam": dat is veiliger, maar maakt plannen moeilijk terug te vinden. Het restrisico (een bestandsnaam met een voornaam staat leesbaar in de map en de zoekindex van de organisatie) hoort in de DPIA (#191).
- **P1. Bestandsnaam, versleuteld:** voor elk `.binnenzak`-bestand dat met een wachtwoordzin versleuteld wordt (versleutelde export, en "Bewaren als" van een plan met `encryption` ≠ `null`) is de standaardnaam **altijd** `signaleringsplan-versleuteld.binnenzak`, nooit met de voornaam. Zo volgt deze app `versleuteling.md` §11 punt 10 (`gezinsplan-versleuteld.binnenzak`). Waarom: de bestandsnaam staat leesbaar naast de ciphertext, net als `app` (§3.6); met de voornaam erin weet iedereen met toegang tot de map, zonder wachtwoordzin, voor welke cliënt een signaleringsplan bestaat. Typt de gebruiker zelf een naam, dan is dat haar keuze; de app stelt er geen voor.
- **P2. SharePoint-metadata, versleuteld:** zet de organisatie de metadata aan (B-22), dan vult de app bij een bestand met `encryption` ≠ `null` de kolom "titel" **niet** in (leeg; een bestaande waarde wordt leeggemaakt). De kolommen "app" (met de waarde `signaleringsplan`) en "laatst gewijzigd" worden wel ingevuld, ook bij een versleuteld bestand (beslist door de PO, §13.1 vraag 11), omdat `app` en `updatedAt` volgens ADR-0012 toch al leesbaar in de envelop staan. Waarom geen titel: de metadata komt in de zoekindex en de lijstweergave van SharePoint, voor iedereen met leesrechten op de bibliotheek, en Microsoft indexeert ze als klare tekst. Een voornaam daar zou net blootleggen wat de versleuteling verbergt. Het gevolg van "app": wie de bibliotheek doorzoekt, ziet welke bestanden signaleringsplannen zijn, en met de mapnaam (vaak de naam van de cliënt) dus ook voor wie. Dat is dezelfde informatie die het bestand zelf al geeft (§3.6), maar sneller vindbaar. Zo opnemen in de DPIA (#191).
- **Recente documenten:** het record van `startscherm.md` §4.1 ongewijzigd, met `app: "signaleringsplan"`, in `binnenzak-recent`. Geen titel, geen bestandsnaam, geen handle (ADR-0015).
- **Diagnoserapport:** dezelfde allowlist als Gezinsplan, met de app-ID en de foutcodes van §9 en §8. Geen aantallen, geen tonen, geen fasenamen.
- **Geschiedenisregels** gebruiken vaste zinnen uit i18n, zonder inhoud: "Plan bewerkt", "Fase toegevoegd", "Fase verwijderd", "Contactpersoon gewijzigd", "Samengevoegd". Nooit de naam van een fase, een item of een contactpersoon. "Plan bewerkt" is de regel die telt voor de auteurs in de PDF (B-57). Een wijziging van alleen de opmaak van een item is een bewerking ("Plan bewerkt").
- **Wisselen van weergave** (`view`) is **geen** bewerking van de inhoud, zoals in Gezinsplan (`weergaven.md` §10, PR #164): geen geschiedenisregel, geen verlenging van een bestaande regel "Plan bewerkt", en wie alleen de weergave wisselde, telt niet als auteur in de dossier-PDF (B-57). Wel: één eigen undo-stap, `updatedAt`, de autosave en de eTag. Technisch hetzelfde pad als Gezinsplan (`change` met `{ authored: false }`), via de gedeelde code van #172 waar die er is.
- **Opmerkingen** verwijzen met `nodeId` naar `kop.id`, een fase-, item- of contact-ID. Een opmerking verwijderen is definitief: het is geen stap die je ongedaan kunt maken, en de app vervangt de opmerking ook in de stapels van ongedaan maken en opnieuw doen door de grafsteen zonder tekst of naam, zodat Ctrl+Z ze nooit terugbrengt (ADR-0001).

### 5.2 Gegevens van derden: contactpersonen

- Naam en telefoonnummer van een contactpersoon zijn persoonsgegevens van iemand die geen gebruiker is (ouder, voogd, arts). Ze staan alleen in de payload, dus in een versleuteld bestand alleen in de ciphertext, en lokaal alleen versleuteld met de toestelsleutel.
- Geen opzoeking, geen validatie via een dienst, geen netwerkverkeer bij invoeren of tonen. De opmaakcontrole is het patroon van §3.3, lokaal.
- **Wanneer een `tel:`-link** *(voorstel aan de PO, nog open: §13.2 vraag 13)*: een klik op een `tel:`-link geeft het nummer door aan de app die het besturingssysteem daarvoor gekoppeld heeft. Op een smartphone is dat de telefoon-app. Op Windows en macOS is dat vaak Teams, Skype, Phone Link of een softphone van een externe leverancier, die het nummer en het tijdstip in haar eigen cloud kan loggen. binnenzak stuurt zelf niets, maar het nummer van een derde verlaat zo wel de browser, ook bij een klik per ongeluk. Daarom:
  - **Standaard** is het nummer alleen een link op een **touchtoestel** (`matchMedia("(pointer: coarse)")` en geen `(any-pointer: fine)`). Op een toestel met muis of trackpad is het gewone tekst, ook op een laptop met touchscherm.
  - De **organisatie** kan dat wijzigen met één instelling, op dezelfde plaats als de toestelmodus (ADR-0007 punt 2: `config.json` of het beleid in de licentietoken): `telLinks: "touch"` (standaard), `"altijd"` of `"nooit"`. De gebruiker zelf kan het niet wijzigen. Een ontbrekende of onbekende waarde geldt als `"touch"`. De instelling bevat geen inhoud.
  - Hoe de app de instelling leest, hoort bij #181 en #188. Komt er geen instelling, dan blijft het bij de standaard.
- **Opbouw van de `tel:`-link:** waar een link getoond wordt (leesversie en bord **op het scherm**, volgens de regel hierboven), wordt een niet-leeg telefoonnummer een link `tel:<nummer>`, met alleen `+` en cijfers in de `href`. De `href` wordt zo gebouwd, in deze volgorde:
  1. Begint het nummer (na weglaten van spaties vooraan) met `+`, dan wordt elke reeks `(0)` (een `0` tussen haakjes, met eventueel spaties binnen de haakjes) **weggelaten**. Waarom: in de schrijfwijze `+32 (0)000 …` is die nul alleen voor wie binnen het land belt; met de landcode erbij mag ze niet gekozen worden. Blijft ze staan, dan geeft `+32 (0)000 00 00 00` de link `tel:+320000000000`, een ongeldig nummer, en belt de begeleider in een crisis niet door.
  2. Daarna worden alle andere tekens behalve `+` en cijfers weggelaten (spaties, `(`, `)`, `/`, `.`, `-`). Haakjes rond iets anders dan een losse `0`, en een nationaal nummer zonder `+` (bv. `(03) 123 45 67` → `tel:031234567`), houden hun cijfers.
  3. Een `+` die niet het eerste teken is, wordt weggelaten. Blijven er geen cijfers over, dan komt er geen link (gewone tekst).

  De getoonde tekst is altijd het nummer zoals ingevuld; alleen de `href` wordt omgezet. Het nummer is al gevalideerd met het patroon van §3.3, dus er kan geen ander schema in de link komen. Het besturingssysteem kiest de app die belt. binnenzak stuurt niets naar een server, maar het nummer gaat wel naar die app (zie hierboven). In bewerkvelden, de afdruk, de PDF en Word is het nummer gewone tekst (geen link-annotatie). In de presentatiemodus geen link.
- De DPIA (#191) vermeldt dat de organisatie de contactpersonen informeert dat hun nummer in het plan staat. Dat is werk van de organisatie, niet van de app.
- De DPIA (#191) vermeldt ook dat een klik op een `tel:`-link het nummer van een derde doorgeeft aan de bel-app van het toestel, die buiten binnenzak valt en het nummer in haar cloud kan loggen. De organisatie kiest met `telLinks` of dat op haar toestellen mag, en welke bel-app ze als standaard instelt.

### 5.3 Afdruk en poster (B-63)

Beslist door de PO op 2026-12-16 (§13.1 vragen 3 en 4). Er zijn twee standaarden, naargelang waar de uitvoer terechtkomt.

**Poster en gewone afdruk** (afdrukken via de app, als poster of gewoon, de PDF op A4 of A3 van §6.4, en de Word-export, §8.1):

- Standaard: voornaam, data, opgesteld door, de fasen met hun lijsten (met opmaak), en per contactpersoon **alleen de rol en "wanneer bellen"**. "Contactgegevens" in B-63 betekent hier: naam en telefoonnummer.
- Drie vinkjes in het afdrukvenster, **standaard uit** en nooit bewaard (ook niet in `localStorage`): **Achternaam tonen**, **Foto tonen**, **Namen en telefoonnummers van contactpersonen tonen**. Bij elke nieuwe afdruk staan ze weer uit.
- Waarom: een poster hangt in een leefgroep waar bezoekers en andere cliënten langskomen (B-63).

**Dossier-PDF** (#184, het exemplaar voor het dossier, B-02):

- Standaard **volledig**: alles van hierboven, **plus** de achternaam en per contactpersoon de naam en het telefoonnummer. **Geen foto.**
- Dezelfde drie vinkjes, maar met een andere standaard: **Achternaam tonen** en **Namen en telefoonnummers van contactpersonen tonen** staan **aan**, **Foto tonen** staat **uit**. Ook hier nooit bewaard: bij elke nieuwe dossier-PDF staan ze weer op deze standaard. De begeleider kan dus voor één export toch iets weglaten.
- Waarom: de dossier-PDF hoort in het dossier van de cliënt, waar het plan volledig moet zijn; ze hangt niet op de leefgroep.
- Komt het plan uit een versleuteld bestand, dan vraagt de dossier-PDF eerst de bevestiging voor een klare kopie (§5.4 punt 2), zoals elke andere uitvoer. In de modus `shared` komt de waarschuwing over downloads erbij, in hetzelfde venster (§5.4).
- De voettekst met de auteurs volgt B-57 en `pdf-export.md` §1.

**Voor alle uitvoer:**

- De keuzes van de vinkjes bepalen alleen wat **op het blad** staat, nooit de metadata (volgend punt) en nooit de bestandsnaam (§5.1).
- Een vinkje staat alleen in het geheugen van het afdrukvenster. Het komt niet in het plan, niet in de geschiedenis en niet in het diagnoserapport.
- **Metadata van de PDF en de dossier-PDF** (#184), naar de regel voor de .docx in §8.1 (ADR-0003 punt 9, B-22): `/Title` is altijd **"Signaleringsplan"**, zonder voornaam of achternaam, ook als de gebruiker de achternaam op de afdruk aanvinkte. `/Subject` en `/Keywords` worden niet ingevuld, of bevatten nooit een naam, telefoonnummer of andere inhoud. `/Author` volgt `pdf-export.md` §1: geen namen in de documenteigenschappen. Hetzelfde geldt voor XMP-metadata, als de PDF die krijgt. Waarom: SharePoint, Drive en Office indexeren die velden en tonen ze in previews en in de lijst van recente bestanden, los van wat er op het blad staat. Wat zichtbaar op het blad staat, volgt de keuzes van het afdrukvenster; de metadata volgt die keuzes nooit.

### 5.4 Wat nooit gebeurt

- Geen inhoud naar een server van ons, geen nieuw domein, geen analytics (ADR-0001).
- Geen leesbare kopie naast het bestand (ADR-0003 punt 9, B-22). PDF en Word zijn bewuste exports.
- **Geen stille klare kopie van een plan uit een versleuteld bestand** (ADR-0012, `versleuteling.md` §4.1 en §11 punt 16 en 17). Elke uitvoer die het plan als klare tekst buiten de app zet, vraagt eerst dezelfde bevestiging als "Toch onversleuteld bewaren" (zelfde tekst, `versleuteling.passphraseSavePlainConfirm`). Annuleren maakt geen kopie. Het gaat om:
  1. afdrukken (ook "Opslaan als PDF" in het afdrukvenster van de browser), als poster of gewoon;
  2. de PDF en de dossier-PDF (#184);
  3. de Word-export (#192);
  4. "Bewaren als" een onversleuteld `.binnenzak`-bestand (standaard stelt de app dan opnieuw de versleutelde export voor);
  5. "Kopie voor iemand buiten het team" (`withoutCollaboration`), die altijd klare tekst is;
  6. een export als PNG of SVG, als Signaleringsplan die ooit krijgt (v1 heeft er geen);
  7. elke latere uitvoer die het plan als klare tekst wegschrijft. Die komt bij het bouwen op deze lijst.

  Geen bevestiging vragen: het plan op het scherm tonen, de presentatie (#183) en een `tel:`-link (geen kopie van het plan; het nummer zelf volgt §5.2). Afdrukken via de browser zelf (Ctrl+P), zonder de knop van de app, toont geen plan, zoals in `versleuteling.md` §4.1.
- **De bevestiging steunt op de blijvende vlag `encryptedOrigin`**, niet op React-state (`versleuteling.md` §11 punt 16). De vlag (het document-id, geen inhoud) staat in de lokale meta van Signaleringsplan en wordt in dezelfde transactie geschreven als het plan. Ze blijft dus staan na herladen, in een nieuw tabblad en na een herstart. Een gewoon geopend onversleuteld bestand, een nieuw plan of een plan uit een sjabloon zet ze uit. Een opmerking plaatsen, oplossen of verwijderen laat ze staan (punt 17). **Fail-closed:** kan de app de vlag niet lezen, dan geldt het plan als afkomstig uit een versleuteld bestand en vraagt elke uitvoer van de lijst hierboven de bevestiging. Een alleen-lezen plan dat uit een versleuteld bestand geopend werd, krijgt dezelfde behandeling. In de modus `shared` staat de vlag alleen in het geheugen, net als het plan zelf (ADR-0007).
- In de modus `shared` (B-01, ADR-0007) blijft er niets lokaal: geen IndexedDB, geen recente documenten, geen afdrukvoorkeuren.
- **Downloads in de modus `shared`.** Een download (PDF, Word, `.binnenzak`, ook een versleutelde) komt terecht in de map Downloads van het toestel of waar de browser hem zet. Die map wist de app niet bij afmelden, sluiten of inactiviteit: ze kan het niet. ADR-0007 vraagt dat er in die modus niets in blijvende opslag blijft. Daarom geldt in de modus `shared`:
  - **Neutrale bestandsnaam:** de voorgestelde naam is voor elke download zonder voornaam: `signaleringsplan.pdf`, `signaleringsplan.docx`, `signaleringsplan.binnenzak` en `signaleringsplan-versleuteld.binnenzak`. Dat geldt ook al krijgt een onversleuteld bestand buiten de modus `shared` wel de voornaam (§13.1 vraag 5). Typt de gebruiker zelf een naam, dan is dat haar keuze.
  - **Waarschuwing bij elke download**, vóór het bestand gemaakt wordt, met een vaste tekst: "Dit is een gedeeld toestel. Het bestand blijft in de map Downloads staan, ook nadat je afmeldt. Bewaar het liever in de map van je organisatie en verwijder het daarna uit Downloads." Knoppen: "Toch downloaden" en "Annuleren". De keuze wordt niet onthouden. Bewaren via de connector rechtstreeks in de cloud van de organisatie (ADR-0002) is geen download en krijgt deze waarschuwing niet.
  - Komt het plan uit een versleuteld bestand, dan verschijnen de bevestiging van hierboven en deze waarschuwing samen in één venster, niet als twee vensters na elkaar.
  - Dit hoort bij #188 (gedeeld toestel). De DPIA (#191) vermeldt het restrisico: de app kan een download niet wissen, en een gebruiker die de waarschuwing wegklikt, laat een kopie achter voor de volgende gebruiker van het toestel.

## 6. Weergaven, afdruk en presentatie

### 6.1 Weergaven

| Weergave | Wat | Waar |
|---|---|---|
| **Bord** (standaard) | De fasen naast elkaar, elk in een vlak met de kleur en het patroon van de toon, een kopband met pictogram, volgnummer en naam ("1 · Groen"), en daaronder de niet-lege lijsten. Contactpersonen staan onder de fasen waarin ze horen. | Scherm vanaf 600 px, afdruk, poster, PDF. |
| **Leesversie** | Dezelfde inhoud onder elkaar: per fase een kop (`h2`) met pictogram en naam, per lijst een `h3` en een `ul`. | Schermlezers, smartphone, Word-export, afdruk als het bord niet past (§6.3). |
| **Editor** | Bewerken van kop, fasen, items en contactpersonen (#180, #181). | Alle toestellen; op smartphone voor lezen en kleine aanvullingen (B-06). |

- **Smartphone (< 600 px, vanaf 360 px):** altijd de leesversie, wat `view` ook zegt (zie hieronder), met de kop van de fase als `position: sticky` bovenaan tijdens het scrollen, zodat je altijd ziet in welke fase je leest. Geen horizontale scroll.
- Het bord staat altijd op het **lichte blad** (`--sheet-bg`), ook in het donkere thema, zoals het blad van Gezinsplan (B-53). Zo zijn er maar één set fasekleuren voor scherm en papier.
- **De gekozen weergave wordt in het plan bewaard** (`view`, §3.3), zoals B-56 voor Gezinsplan (beslist door de PO op 2026-12-16, §13.1 vraag 6). Ze reist mee met het bestand, naar een ander toestel en in de afdruk.
  - Een nieuw plan heeft geen `view`; dat geldt als `bord`. De app schrijft het veld pas als iemand een weergave kiest.
  - De keuze is een groep van twee knoppen ("Bord", "Leesversie") met `aria-pressed`, bedienbaar met het toetsenbord.
  - **Smartphone (< 600 px):** toont **altijd** de leesversie, ongeacht `view`. De keuzeknoppen zijn er verborgen. Het toestel **wijzigt `view` niet**: openen, lezen of bewerken op een smartphone laat het veld zoals het was, en een bewaren vanaf de smartphone schrijft dezelfde waarde terug (ook "ontbreekt" blijft "ontbreekt"). Een venster dat breder wordt dan 600 px, toont weer de bewaarde weergave.
  - Wisselen is een wijziging van het plan (één undo-stap, autosave), maar geen bewerking van de inhoud: geen geschiedenisregel en geen auteur (§5.1, B-57).
  - **Samenvoegen:** de recentste keuze wint (§4.2 regel W).
  - **Alleen-lezen** plan (bv. `nieuwere-payload`, of een map zonder schrijfrechten): wisselen kan op het scherm, maar wordt niet bewaard.
  - **Modus `shared`:** de keuze zit in het plan, dus ze volgt het bestand of de cloud van de organisatie. Niets over de weergave in `localStorage`, `sessionStorage` of andere opslag op het toestel.
  - **Afdruk en PDF** (ook de dossier-PDF) volgen `view`: `bord` geeft de bord-afdruk (met de terugval van §6.3), `leesversie` de leesversie-afdruk. Dat geldt ook als de afdruk vanaf een smartphone gestart wordt. De **poster** is altijd het bord (een poster is het bord, §6.4), de **Word-export** altijd de leesversie (§8.1), de **presentatie** haar eigen kader (§6.5).
  - `view` is geen persoonsgegeven, maar zit in een versleuteld bestand gewoon in de ciphertext, zoals de hele payload (§3.6).

### 6.2 Papier

- **Standaard: A4 liggend.** Keuze: A4 of A3, liggend of staand, via `pageRule` uit `@binnenzak/export` (#173), zonder inline stijl (CSP).
- **Indeling van het bord:**
  - 1 tot 3 fasen: één rij, kolommen naast elkaar.
  - 4 tot 6 fasen: twee rijen van hoogstens drie, in leesvolgorde (eerst de bovenste rij van links naar rechts). Het volgnummer in de kop maakt de volgorde ondubbelzinnig.
  - Meer dan 6 fasen (alleen mogelijk na samenvoegen): de leesversie-afdruk (§6.3), met een melding.
- De afdruk toont geen knoppen, opmerkingen of geschiedenis. Wel: voornaam, data, opgesteld door, en een voettekst met datum van afdruk en paginanummer.

### 6.3 Lettergrootte en wat als het niet past

| Uitvoer | Itemtekst standaard | **Minimum** | Fasekop | Plankop (naam) | Voettekst |
|---|---|---|---|---|---|
| Afdruk A4 | 12 pt | **10 pt** | ≥ 16 pt, vet | ≥ 20 pt | ≥ 9 pt |
| Poster A3 | 16 pt | **14 pt** | ≥ 24 pt, vet | ≥ 28 pt | ≥ 9 pt |
| PDF A4 / A3 | als afdruk A4 / A3 | **10 pt / 14 pt** | idem | idem | ≥ 9 pt (`pdf-export.md` §2) |
| Presentatie (scherm) | 21 pt (28 CSS-px) | **16,5 pt (22 CSS-px)** | ≥ 1,5 × itemtekst | | n.v.t. |

- Een optie **Groter lettertype** zet de standaard op 125 %; het minimum blijft.
- **Past het bord niet op één blad** bij de standaardgrootte, dan verkleint de app stap voor stap tot het minimum. Past het dan nog niet, dan verkleint ze **niet verder**: ze gebruikt de **leesversie-afdruk** (fasen onder elkaar, paginabreuk toegelaten tussen items maar nooit direct na een fasekop, en de fasekop herhaald met "(vervolg)" bovenaan een nieuwe pagina). Een melding zegt dat ("Het plan past niet op één blad. Het wordt over meerdere bladen afgedrukt."), met de tip A3 of minder tekst.
- Het minimum van 14 pt op A3 is A4 × √2, dus een A4 die op A3 vergroot wordt, haalt het ook. Of 14 pt op een poster van op 2 tot 3 meter leesbaar is, weten we niet (§13.3).

**Opmaak in items en de leesbaarheid.** De opmaak mag de minima en het onderscheid tussen items nooit aantasten:

- Opmaak verandert **nooit de lettergrootte**: vet en cursief hebben dezelfde grootte als de itemtekst, en er zijn geen koppen in een item. De minima van de tabel gelden voor elk stuk tekst, ook in een opsomming in een item.
- **Vet** is het lettertype in een zwaardere snede (Atkinson Hyperlegible Next, lokaal, B-09), geen kleur. **Cursief** krijgt geen andere kleur of achtergrond. Op de poster blijft cursief leesbaar door de minimumgrootte; of lange cursieve stukken op afstand goed te lezen zijn, weten we niet (§13.3). De hulptekst in de editor raadt aan cursief kort te houden.
- Een **opsomming in een item** springt in met hoogstens 1 em en heeft een eigen opsommingsteken (een streepje "–"), zodat ze niet te verwarren is met de items zelf (een bolletje "•"). Er is maar één niveau (§3.3.1), dus de kolom wordt nooit smaller dan 1 em.
- Alinea's in een item krijgen een kleine witruimte ertussen (0,25 em), items een grotere (0,6 em), zodat je ziet waar een item stopt.
- Het algoritme dat de lettergrootte kiest, meet de **gerenderde hoogte** met opmaak en opsommingen, niet het aantal tekens. Het lange plan uit de fixtures heeft daarom items met een opsomming (§11.1).
- In zwart-wit blijft vet zichtbaar (gewicht); er is geen opmaak die alleen op kleur steunt (WCAG 1.4.1).
- Vet en cursief zitten in de HTML als `strong` en `em`, dus een schermlezer krijgt dezelfde tekst; de nadruk wordt doorgaans niet voorgelezen. De betekenis mag dus nooit alleen in de opmaak zitten. De hulptekst zegt dat ("Schrijf 'niet' en zet het vet, in plaats van alleen vet te zetten.").

### 6.4 Poster

"Als poster" = de A3-afdruk via de browser, **plus** de vector-PDF op A3 (#184). Tekst in de PDF is vectortekst, dus een drukkerij kan ze zonder verlies vergroten naar A2 of A1. De app biedt zelf **geen** A2 of A1 aan in de browser (onbetrouwbaar per printer en browser).

### 6.5 Presentatie (#183)

Het presentatiekader uit #174. Een overzichtsslide (de fasen als kleine vlakken) en daarna één slide per fase met al haar lijsten (items met hun opmaak, met dezelfde regels als hierboven) en de contactpersonen van die fase (rol en "wanneer"; naam en nummer alleen als het plan geopend is en de gebruiker het in de presentatie aanzet, niet bewaard). Past een fase niet bij het minimum van §6.3, dan wordt de slide scrollbaar; de tekst wordt niet kleiner. Bij elke slidewissel kondigt een live-regio de fase aan ("Fase 2 van 3: Oranje").

## 7. Kleur en toegankelijkheid (B-09, WCAG 2.2 AA)

### 7.1 De zes tonen

Elke toon heeft een kleur, een pictogram (vorm) en een patroon. Kleur is **nooit** de enige drager (WCAG 1.4.1): elke fase toont ook altijd haar **naam**, haar **volgnummer** en het **pictogram**, en het vlak heeft het **patroon**. De pictogrammen zijn lokale SVG-vormen in de app, met `aria-hidden="true"` (de naam staat ernaast als tekst).

| Toon | Rand en kopband (`--fase-<toon>`) | Vlak (`--fase-<toon>-vlak`) | Rand in donker thema (editor) | Pictogram | Patroon (zwart-wit) |
|---|---|---|---|---|---|
| `groen` | `#1E7B34` | `#E7F4EA` | `#5FD49A` | cirkel | geen (effen), dunne doorlopende rand |
| `oranje` | `#B54708` | `#FEF0E1` | `#F7A35C` | driehoek | diagonale strepen, rand in streepjes |
| `rood` | `#B42318` (= `--danger`) | `#FDE8E7` | `#FF8A80` | achthoek | kruisarcering, dikke dubbele rand |
| `blauw` | `#1A3FA8` (= `--accent`) | `#E8EEFC` | `#A3BDFF` | vierkant | stippen, rand in puntjes |
| `paars` | `#6941C6` | `#F1ECFD` | `#B9A3FF` | ruit | horizontale strepen |
| `grijs` | `#475467` (= `--ink-2`) | `#EEF0F3` | `#A2ACBD` | zeshoek | verticale strepen |

Het patroon staat licht in het vlak (de tekst staat op een effen witte of vlak-gekleurde achtergrond per lijst, zodat het patroon de leesbaarheid niet schaadt) en sterk in de kopband en de rand. Patronen zijn CSS-gradiënten of lokale SVG in het stijlblad, geen afbeeldingen van buiten.

### 7.2 Contrastwaarden

Gemeten met de formule van WCAG 2.x (relatieve luminantie).

| Toon | Witte koptekst op kopband (≥ 4,5:1) | Rand op wit blad (≥ 3:1, 1.4.11) | Tekst `#222` op vlak (≥ 4,5:1) | Rand op vlak (≥ 3:1) | Donkere rand op `--paper` donker `#171C25` (≥ 3:1) |
|---|---|---|---|---|---|
| `groen` | 5,33 | 5,33 | 14,04 | 4,70 | 9,25 |
| `oranje` | 5,43 | 5,43 | 14,22 | 4,85 | 8,42 |
| `rood` | 6,57 | 6,57 | 13,54 | 5,60 | 7,48 |
| `blauw` | 9,05 | 9,05 | 13,69 | 7,79 | 9,18 |
| `paars` | 6,62 | 6,62 | 13,76 | 5,72 | 7,93 |
| `grijs` | 7,69 | 7,69 | 13,94 | 6,73 | 7,46 |

- Elke koptekst op de kopband is minstens 16 pt vet (§6.3), maar ook als gewone tekst halen alle tonen 4,5:1.
- **Zwart-wit:** groen (`#1E7B34`) en oranje (`#B54708`) hebben bijna dezelfde grijswaarde (luminantie 0,147 en 0,143). Afgedrukt in grijs zijn ze **alleen** door naam, volgnummer, pictogram en patroon te onderscheiden. Dat is precies waarom die vier verplicht zijn.
- **Kleurenblindheid:** groen, oranje en rood zijn voor wie deuteranoop of protanoop is moeilijk te onderscheiden; ook daar dragen naam, pictogram en patroon de betekenis.
- De waarden komen als tokens in `packages/ui/src/tokens.css` (`--fase-<toon>`, `--fase-<toon>-vlak`, `--fase-<toon>-donker`), en `tokens.test.ts` bewaakt de drempels van deze tabel (#182). Het blad is altijd licht, dus er is geen donkere variant van het vlak.

### 7.3 Overige toegankelijkheid

- Bord: elke fase is een `section` met een kop; de volgorde in de DOM is de volgorde van de fasen, ook in de raster-indeling van 4 tot 6 fasen.
- Editor: alles met het toetsenbord, herordenen met knoppen (2.5.7), tikdoelen minstens 44 px op touch (zoals B-54), foutmeldingen gekoppeld met `aria-describedby` en zonder de ingevoerde waarde te herhalen.
- Leesversie is de tekstuele equivalent van het bord (1.1.1, 1.3.1).
- Meldingen via de bestaande live-regio's (4.1.3).

## 8. Word (B-65)

### 8.1 Export naar .docx (#192)

- Lokaal in de browser, als download, met de bevestiging van §5.4 bij een plan uit een versleuteld bestand.
- Inhoud = de leesversie, altijd (ook als `view` `bord` is), met de keuzes van het afdrukvenster van de poster en de gewone afdruk (§5.3: standaard rol en "wanneer bellen", naam en nummer pas na een keuze): titel "Signaleringsplan" en de voornaam, per fase een kop 1 met de naam en het volgnummer (de kleur is opmaak, de naam draagt de betekenis), per lijst een kop 2 en een opsomming, de contactpersonen als tabel. Of de Word-export de standaard van de dossier-PDF moet volgen, is open (§13.2 vraag 14).
- **Opmaak van een item blijft behouden** (§13.1 vraag 2). De export leest de **gesaneerde** HTML met `DOMParser` en loopt over de knooppunten van de subset van §3.3.1; al de rest bestaat na de sanitizer niet meer.
  - `strong` → een run met `w:b`; `em` → een run met `w:i`; beide → `w:b` en `w:i`.
  - Het item zelf is een lijstpunt op niveau 0 van de opsomming van de lijst. De eerste `p` van het item is de tekst van dat lijstpunt; een volgende `p` wordt een alinea zonder opsommingsteken met dezelfde inspringing.
  - Een `ul` in het item → lijstpunten op **niveau 1** van dezelfde nummering, met het streepje als opsommingsteken (zoals op het blad, §6.3).
  - `br` → `w:br`.
  - Tekst gaat als tekst in `w:t` (met `xml:space="preserve"`), door de XML-schrijver van de bibliotheek, nooit door strings aan elkaar te plakken.
- **Documenteigenschappen** (`docProps/core.xml`, `app.xml`): `dc:title` "Signaleringsplan", geen `dc:creator`, geen `cp:lastModifiedBy`, geen voornaam, geen bedrijfsnaam (ADR-0003 punt 9). Een test leest het zip-archief en controleert dat.
- Geen ingesloten lettertype, geen externe relaties (`TargetMode="External"`), geen macro's.
- De bibliotheek (schrijven van een zip of docx) wordt in #192 gemotiveerd, lazy geladen, en mag geen netwerkcode bevatten (privacy-guard).

### 8.2 Import uit Word (#193)

- Lokaal: de gebruiker kiest een `.docx`. Er gaat niets naar buiten. Een `.doc` of `.docm` wordt geweigerd.
- Het resultaat is een **voorstel**: een nieuw plan met nieuwe ID's, dat de begeleider in een overzicht nakijkt vóór het een plan wordt. Niets wordt stil overgenomen.
- Toewijzing: een kop of tabelkolom die (zonder hoofdletters) "groen", "oranje" of "rood" bevat, wordt een fase met die toon; een tussenkop die "signalen", "wat helpt", "wat niet" of "uitlokken"/"trigger" bevat, bepaalt de lijst; elk lijstpunt op het bovenste niveau of elke alinea wordt een item. Alles wat niet in te delen is, komt in een lijst "Niet ingedeeld" in het voorstel, die de begeleider zelf verdeelt of weggooit.
- **Opmaak** (§13.1 vraag 2): vet en cursief blijven, en lijsten blijven waar dat kan.
  - Een run met `w:b` wordt `strong`, met `w:i` wordt `em`. `w:b` of `w:i` met `w:val` `0`, `false` of `off` telt als uit. Vet of cursief dat alleen uit een stijl komt (bv. de stijl "Zwaar"), wordt niet gevolgd: alleen directe opmaak op de run. Dat is eenvoudiger en de pilot moet tonen of het volstaat (§13.3).
  - Een lijstpunt op niveau 0 wordt een item. Lijstpunten op een dieper niveau direct eronder worden een `ul` in dat item (één niveau; dieper wordt platgemaakt naar dat ene niveau).
  - Onderstreping, kleur, markering, lettertype, lettergrootte, koppen in een item, tabellen in een cel en genummerde lijsten (als opsomming overgenomen) vallen weg; de tekst blijft.
  - De import bouwt de HTML met DOM-methodes (`createElement`, `textContent`), **nooit** door strings aan elkaar te plakken, en stuurt het resultaat daarna door de sanitizer van §3.3.1 (profiel `beperkt`), zoals elke andere invoer.
  - **Afkappen:** is de zichtbare tekst van een item langer dan 300 tekens, of de HTML langer dan 600, dan kapt de import af op de laatste woordgrens vóór de limiet, op de DOM (de opmaak blijft correct gesloten), en markeert het item in het voorstel met "Ingekort". Eén melding voor het hele voorstel, met het aantal ingekorte items, zonder inhoud.
- **Contactpersonen** worden **niet** automatisch herkend (beslist door de PO, §13.1 vraag 7): telefoonnummers en namen in de tekst blijven gewone tekst, in het item waar ze staan of in "Niet ingedeeld". De begeleider zet ze zelf in de lijst contactpersonen. Waarom: een fout herkend nummer in een crisisplan is erger dan geen herkenning, en herkenning zou heuristieken op persoonsgegevens vragen.
- Afbeeldingen, links, opmerkingen en bijgehouden wijzigingen uit Word worden genegeerd.
- **Beveiliging:** een `.docx` is een zip-archief, dus onbetrouwbare invoer. Hoogstens **10 MB** gecomprimeerd, hoogstens **50 MB** uitgepakt in totaal en **1000** bestanden in het archief (zip-bom). Alleen `word/document.xml` (en `word/numbering.xml` voor lijsten) wordt gelezen, met `DOMParser` (`application/xml`), die geen externe entiteiten ophaalt. Geen `innerHTML` met inhoud uit het bestand. Het resultaat gaat door dezelfde validatie als een `.binnenzak`-bestand.
- Foutcodes: `docx-te-groot`, `docx-ongeldig`, `docx-leeg`. De meldingen bevatten geen inhoud of bestandsnaam.

## 9. Foutgevallen

Een fout heeft een code; de melding komt uit i18n; geen inhoud, namen, nummers of veldwaarden in melding, log of diagnoserapport (ADR-0001, B-16).

| Code | Wanneer | Gedrag | Melding (nl-BE) |
|---|---|---|---|
| `andere-app` | `app` ≠ `signaleringsplan` | Weigeren; de launcher kan het bestand naar de juiste app sturen (#179) | Dit bestand hoort bij een andere binnenzak-app. |
| `ongeldig` | Schema van §3.3 geschonden (types, te lange tekst, `item.html` langer dan 600 tekens of geen string, besturingsteken in `item.html`, te veel items of fasen, 0 fasen, onbekende toon, dubbele ID, ongeldige datum, telefoon met letters, foto die geen toegelaten data-URL is) | Weigeren | Dit bestand is beschadigd of onvolledig en kon niet geopend worden. |
| `nieuwere-payload` | `schemaVersion` > 1 | Alleen-lezen openen, niets terugschrijven | Dit plan is gemaakt met een nieuwere versie van Signaleringsplan. Je kunt het bekijken en exporteren, maar niet wijzigen. |
| `te-groot`, `geen-json`, `geen-envelop`, `nieuwere-envelop`, `versleuteld`, `groot` | Zoals `bestandsformaat.md` §7 | Idem | Idem, met "Signaleringsplan" in plaats van "Gezinsplan" waar de app genoemd wordt |
| `docx-te-groot`, `docx-ongeldig`, `docx-leeg` | §8.2 | Geen voorstel | Dit Word-bestand kon niet ingelezen worden. / … is te groot. / … bevat geen tekst die we konden overnemen. |
| (geen code) | Plan past niet op één blad | Leesversie-afdruk (§6.3) | Het plan past niet op één blad. Het wordt over meerdere bladen afgedrukt. |
| (geen code) | Twee fasen met dezelfde toon | Openen, uitleg in de editor | Twee fasen hebben dezelfde kleur. Kies voor elke fase een andere kleur. |
| (geen code) | `item.html` met tags of attributen buiten de subset (§3.3.1) | Openen; de sanitizer haalt ze weg, de tekst blijft; geen log | (geen melding) |
| (geen code) | `view` onbekend, `null`, geen string of met hoofdletters | Openen; het veld valt weg vóór de schemacontrole, het plan toont het bord; geen log | (geen melding) |
| (geen code) | Item met meer dan 300 zichtbare tekens (bestand van buiten de app) | Openen en tonen; de editor laat niets meer toevoegen tot het korter is | Dit item is langer dan 300 tekens. Maak het korter om verder te typen. |
| (geen code) | Plakken of typen boven 300 zichtbare tekens of 600 tekens HTML | Geweigerd in de editor, niets afgekapt | Deze tekst is te lang voor één item. Verdeel hem over meer items. / Dit item heeft te veel opmaak. Haal wat vet of cursief weg. |
| (geen code) | Word-import kapte items af | Voorstel, items gemarkeerd "Ingekort" | Een aantal items was te lang en is ingekort. Kijk ze na. (met het aantal) |

## 10. Beveiligingsoverwegingen

1. **Elk bestand en elke import is onbetrouwbare invoer** (`bestandsformaat.md` §8). Alle velden behalve `item.html` worden altijd als tekst gerenderd (React-tekstknooppunten), nooit als HTML.
2. **`item.html`** is HTML uit een onbetrouwbare bron. Daarom (§3.3.1):
   - De sanitizer is DOMPurify (audited, lokaal, geen netwerk), in het profiel `beperkt`: zes tags, **geen enkel attribuut**. Er kan dus geen `href`, `src`, `style`, `on*`, `class` of `id` door, en geen URL die de browser zou ophalen (ADR-0001). Geen eigen HTML-parser of eigen sanitizer.
   - Hij draait bij lezen, bij plakken, bij de Word-import en opnieuw vlak vóór elke rendering (`dangerouslySetInnerHTML` alleen met de uitvoer van de sanitizer van datzelfde moment, in één component, zodat een review het makkelijk vindt).
   - De CSP blijft zoals in Gezinsplan (`style-src 'self'`, geen `unsafe-inline`, geen externe bronnen): een tweede verdediging als er toch iets doorglipt.
   - In het samenvoegscherm, de geschiedenis, de opmerkingen en het diagnoserapport komt nooit ruwe HTML: het samenvoegscherm rendert gesaneerd, de rest bevat geen inhoud.
   - Word-export en -import lezen of bouwen de HTML via de DOM, nooit door strings te plakken of met reguliere expressies op HTML.
3. **`tel:`-links** worden alleen gebouwd uit een nummer dat het patroon van §3.3 haalt, volgens de stappen van §5.2; de `href` bevat alleen `tel:`, hoogstens één `+` vooraan, en cijfers. Standaard alleen op een touchtoestel, tenzij de organisatie met `telLinks` anders kiest (§5.2).
4. **Foto:** alleen png, jpeg of webp als data-URL, opnieuw gecodeerd via canvas bij het toevoegen (EXIF met locatie valt zo weg), verkleind tot 1600 px.
5. **Prototype-vervuiling:** een fixture met `__proto__` en `constructor` op elk niveau; samenvoegen gebruikt `Map`'s per ID, geen `Object.assign` of eigen deep-merge (`bestandsformaat.md` §8 punt 4).
6. **Kleuren en weergave:** de toon en `view` zijn een `enum`; een kleur, klasse of weergave komt nooit als vrije waarde uit het bestand in een stijl, een klassenaam of een component-lookup. Zo kan een bestand geen CSS injecteren of een onverwachte component kiezen.
7. **Word:** limieten tegen zip-bommen, geen externe entiteiten, geen macro's (§8.2).
8. **Geen eigen cryptografie:** versleuteling volgt `versleuteling.md` (WebCrypto, AES-GCM, PBKDF2).
9. **Geen netwerk:** de app doet geen verzoek bij openen, bewerken, samenvoegen, afdrukken, exporteren of importeren, behalve de connectors naar de cloud van de organisatie (ADR-0002) en het tokenverzoek van de licentie, zonder inhoud.

## 11. Testplan

### 11.1 Fixtures (#175)

In `packages/core/fixtures/signaleringsplan/`, met fictieve gegevens (geen echte namen; telefoonnummers uit de reeks `+32 000 …`, die niet kan bestaan: zie [`bestandsformaat.md`](bestandsformaat.md) §10.1).

| Map | Inhoud | Verwachting |
|---|---|---|
| `geldig/` | volledig plan (3 fasen, alle lijsten, 3 contactpersonen, beide data, items met vet, cursief en een opsomming); minimaal plan (1 fase, leeg, zonder `view`); lang plan (6 fasen, 20 items per lijst van 300 zichtbare tekens, waarvan een deel met een opsomming van 5 punten en vette stukken, 20 contactpersonen); 12 fasen en 40 items van 600 tekens HTML (na samenvoegen); dubbele toon; lege fasenaam en lege items (`""` en `<p></p>`); verweesde `faseIds`; met foto; sjabloon; onbekende velden op elk niveau; `view: "leesversie"`; `view: "bord"`; item met 301 tot 600 zichtbare tekens (van buiten de app); versleuteld (PBKDF2, met markeerteksten, ook in een `strong` en een `li`) | Schema geldig; round-trip byte-gelijk (ook met verweesde `faseIds`: de schrijver ruimt niet op, §4.2 C3; ook `view` en een ontbrekend `view` blijven zoals ze waren) |
| `geldig/` (sanitizer) | `opmaak-buiten-subset`: items met `<script>`, `<img src="https://…">`, `<a href="javascript:…">`, `<p style="…" onclick="…" class="…">`, `<b>`, `<i>`, `<u>`, `<ol>`, `<h1>`, `<table>`, een geneste `ul` in een `li`, losse tekst zonder `p`, een `li` buiten een `ul`, `<svg><image href="https://…">`, en mXSS-patronen uit de testreeks van `sanitize.test.ts` | Schema geldig (Ajv ziet alleen strings); de lezer geeft per item de verwachte gesaneerde HTML (vastgelegd naast de fixture); geen attribuut, geen URL, geen `script`; de tekst blijft; geen netwerkverzoek bij renderen |
| `geldig/` (weergave) | `view-onbekend`: `view` met `"Bord"`, `"kaart"`, `null`, `3` (vier bestanden) | Openen zonder melding en zonder log, het plan toont het bord, `view` is in het model weggevallen |
| `geldig/` (sjabloon) | `sjabloon-met-persoonsgegevens`: `kind: "template"` met markeerteksten in voornaam, achternaam, foto, data, opgesteld door, contactnaam en telefoon | Schema geldig; een plan eruit heeft die velden leeg (§3.8 S2) |
| `geldig/` (sjabloon) | `sjabloon-met-onbekende-velden`: `kind: "template"`, `schemaVersion` 1, met een onbekend veld met een markeertekst op elk niveau (envelop, payload, `kop`, fase, item, contactpersoon), bv. `"notitie": "MARKEER-ONBEKEND-…"` | Schema geldig; een plan eruit bevat geen enkel onbekend veld en geen markeertekst (§3.8 S2) |
| `geldig/` (sjabloon) | `sjabloon-versleuteld-met-onbekende-velden`: dezelfde inhoud als hierboven, versleuteld met een wachtwoordzin (PBKDF2), zodat het onbekende envelopveld na het versleutelen in `extra` zit (ADR-0016) | Schema geldig; na ontsleutelen bevat een plan eruit geen `extra`, geen enkel onbekend veld en geen markeertekst (§3.5, §3.8 S2) |
| `ongeldig/` | 0 fasen; 13 fasen; 41 items; `item.html` van 601 tekens; `item.html` als getal of object; `item.tekst` in plaats van `item.html` (ontbrekend verplicht veld); `\n` of een ander besturingsteken in `item.html`; omschrijving van 201 tekens; onbekende toon; toon `"Rood"`; dubbele ID; `faseIds` geen UUID; datum `2026-02-30`; telefoon `javascript:alert(1)`; foto als `https://`-URL; foto SVG; besturingsteken in een naam; `__proto__`-sleutels | Schema ongeldig; lezer geeft `ongeldig` (behalve `__proto__`: geen vervuiling) |
| `toekomst/` | `schemaVersion` 2 | Alleen-lezen |
| `andere-app/` | een Gezinsplan-bestand | `andere-app` |

### 11.2 Kern (Vitest)

1. Ajv en de runtime-validatie zijn het eens over elke fixture. Dat kan, omdat de limiet van 300 zichtbare tekens alleen een editorlimiet is (§3.3.1) en een onbekende `view` vóór beide controles wegvalt (zoals in Gezinsplan: de test haalt het veld eerst weg met dezelfde functie als de lezer).
2. Round-trip: lezen en schrijven zonder wijziging geeft dezelfde tekst; onbekende velden blijven (onversleuteld) of volgen ADR-0016 (versleuteld).
3. Versleuteld: geen enkele markeertekst uit voornaam, achternaam, items, fasenamen, rol, naam of telefoon staat leesbaar in het bestand (zoek op de JSON-vorm `"voornaam":"…"` én op de markeertekst zelf).
4. `migrate(1, p)` is de identiteit; `schemaVersion` 2 geeft `readOnly` en wordt niet teruggeschreven.
5. Sjabloon → plan: alle ID's nieuw, `faseIds` mee omgezet, sjabloon ongewijzigd, persoonsvelden leeg en geen onbekende velden (§3.8 S2; de privacytest staat in §11.4 punt 10).
6. Elke foutcode van §9: de melding en elk logbericht bevatten geen markeertekst uit het bestand (gespiede `console`).
7. **Sanitizer, profiel `beperkt`** (in het pakket van §3.10): de subset blijft byte-gelijk; elk geval van `geldig/opmaak-buiten-subset` geeft de vastgelegde uitvoer; geen enkel attribuut overleeft; de sanitizer is idempotent (`s(s(x)) = s(x)`); niet-strings geven `""`; een gespiede `fetch` en een `Image`-constructor worden nooit aangeroepen. Het profiel `gezinsplan` geeft na de verhuizing exact dezelfde uitvoer als vandaag (de bestaande `sanitize.test.ts`, ongewijzigd groen).
8. **Zichtbare tekst:** tabeltest voor de teller: `<p>abc</p>` → 3; `<p><strong>a</strong>b</p>` → 2; `<p>a</p><p>b</p>` → 2 (grenzen tellen niet); `<p>a<br>b</p>` → 2; `<p>&amp;</p>` → 1; `<ul><li><p>a</p></li><li><p>b</p></li></ul>` → 2; `é` als `e` + combinerend accent → 1 na NFC; een emoji → 1 codepunt (of 2 bij een samengestelde emoji: zo vastgelegd, niet als grafeem geteld).
9. **Editor (#180):** Ctrl/Cmd+B en Ctrl/Cmd+I werken en de knoppen hebben `aria-pressed`; de opsomming kan niet genest worden (Tab in een lijstpunt nest niet maar gaat naar het volgende bedienbare element, zodat het toetsenbord niet vastzit, WCAG 2.1.2); plakken van een Word-fragment met kleur, onderstreping, een tabel en een afbeelding houdt alleen vet, cursief en de opsomming; plakken boven 300 zichtbare tekens wordt geweigerd met de melding, het item blijft ongewijzigd; de teller wordt aangekondigd bij 250 en 300, niet bij elke toets.

### 11.3 Samenvoegen (#176)

1. De dertien voorbeelden van §4.4 als tabeltest, met de verwachte uitkomst of de verwachte conflictlijst.
2. Een conflict in een fase, item of contactpersoon heeft nooit een voorselectie en valt niet onder een bulkkeuze; ook niet voor een fase met toon `rood`, en ook niet als die hernoemd is (test met A3, F3, V2, plaats).
3. Commutativiteit waar geen conflict is: `merge(basis, A, B)` en `merge(basis, B, A)` geven dezelfde inhoud (volgorde van nieuwe onderdelen aan beide kanten uitgezonderd: die van "mijn" versie eerst, zoals `mergeComments`).
4. Idempotent: `merge(basis, A, A)` = A.
5. Samenvoegen van twee versies aan de editorlimiet geeft een schema-geldig resultaat (12 fasen, 40 items).
6. Geen netwerk en geen inhoud in logs: gespiede `fetch` en `console`.
7. ID's overleven opslaan, versleutelen, ontsleutelen en samenvoegen.
8. C3: een samenvoeging waarin de andere kant fase R verwijderde (F2) en c1.faseIds = [R] had, geeft c1.faseIds = []; een gewoon bewaren van een bestand met een verweesde `faseIds` laat die ID staan (byte-gelijk).
9. `item.html`: een wijziging van alleen de opmaak aan één kant wordt overgenomen (A1); aan beide kanten verschillend is een conflict zonder voorselectie, ook bij gelijke zichtbare tekst (voorbeelden 10 en 11); het conflictmodel bevat de gesaneerde HTML van beide kanten en een vlag "alleen opmaak", geen ruwe HTML van buiten de sanitizer.
10. `view` (regel W): een tabeltest met basis `bord`, `leesversie` en ontbrekend, tegen alle combinaties aan beide kanten, met en zonder basis, en met gelijke `updatedAt`; nooit een conflict, nooit in de lijst van conflicten of in het overzicht per fase.

### 11.4 Privacy

1. `document.title` bevat nooit de voornaam (test met een markeernaam).
2. Recente documenten: het ruwe record bevat exact `id, v, app, kind, key, at` en geen markeertekst (`startscherm.md` §12 test 12).
3. Diagnoserapport: geen markeertekst uit een volledig plan (naar `diagnose.privacy.test.tsx`).
4. Geschiedenisregels: alleen vaste zinnen; geen fasenaam, item, naam of nummer. Een wijziging van alleen de opmaak van een item geeft "Plan bewerkt". **Wisselen van weergave** geeft geen regel, verlengt geen bestaande regel, en een gebruiker die alleen de weergave wisselde, staat niet bij de auteurs van de dossier-PDF (B-57); de wissel is wel één undo-stap en undo brengt de vorige weergave terug zonder de inhoud te raken.
5. Afdruk en poster: zonder vinkjes geen achternaam, foto, naam of nummer van een contactpersoon in de afdrukweergave, wel rol en "wanneer bellen"; met vinkje wel; na sluiten staan de vinkjes weer uit en is niets bewaard (`localStorage`, IndexedDB). **Dossier-PDF:** zonder iets aan te raken staan achternaam en naam en nummer van de contactpersonen in de PDF (tekstlaag van de PDF), de foto niet; uitvinken haalt ze weg; bij de volgende dossier-PDF staan de vinkjes weer op de standaard (achternaam en contacten aan, foto uit) en niets is bewaard. Bij een plan uit een versleuteld bestand vraagt de dossier-PDF eerst de bevestiging (punt 12).
6. Word-export: `docProps/core.xml` en `app.xml` bevatten geen markeertekst; geen externe relaties; standaard geen naam of nummer van een contactpersoon (§5.3). **Opmaak:** een item `<p><strong>Niet</strong> <em>aanraken</em></p><ul><li><p>a</p></li></ul>` geeft in `word/document.xml` een run met `w:b`, een run met `w:i` en een lijstpunt op niveau 1; een markeertekst `<script>` in de tekst komt als tekst in `w:t`, niet als element (ge-escaped door de XML-schrijver).
7. `tel:`-link: alleen `tel:`, een `+` vooraan en cijfers in de `href`; geen link in afdruk, PDF en Word. Tabeltest (§5.2):
   - `+32 000 00 00 00` → `tel:+32000000000`
   - `+32 (0)000 00 00 00` → `tel:+32000000000` (de `(0)` valt weg)
   - `+32 ( 0 ) 000/00.00.00` → `tel:+32000000000`
   - `0000 00 00 00` → `tel:0000000000`
   - `(03) 123 45 67` → `tel:031234567` (geen `+`, dus de haakjes vallen weg maar de cijfers blijven)
   - `+31 (0)20 000 0000` → `tel:+31200000000`
   - `00 32 (0)000 00 00 00` → `tel:00320000000000` (zonder `+` wordt `(0)` niet herkend; een bekende beperking, in de hulptekst raadt de editor `+32` aan)
   - `+` of `()` → geen link
8. **Versleutelde bestandsnaam (P1):** een plan met voornaam `Robinmarker` versleuteld exporteren, en "Bewaren als" van een plan met `encryption` ≠ `null`, stellen `signaleringsplan-versleuteld.binnenzak` voor; de voorgestelde naam bevat de markeernaam nooit. Onversleuteld bewaren buiten de modus `shared` stelt `Robinmarker-signaleringsplan.binnenzak` voor, en een PDF en Word-export `Robinmarker-signaleringsplan.pdf` en `.docx` (§13.1 vraag 5). Een lege voornaam geeft `signaleringsplan.binnenzak`; een voornaam met `/`, `\` of `..` geeft geen pad (opschoning van §5.1).
9. **SharePoint-metadata (P2):** met metadata aan schrijft de connector bij een versleuteld bestand geen titel (leeg, ook als er een oude waarde stond) en nooit de markeernaam; bij een onversleuteld bestand de voornaam. Test op de aanvraag die de connector naar Graph stuurt (gemockt), niet alleen op de UI.
10. **Sjablonen (S1, S2):** "Bewaren als sjabloon" van een volledig plan met markeerteksten in voornaam, achternaam, foto, opgesteld door, data, contactnaam, telefoon, `history`, `comments`, onbekende payloadvelden en een onbekend envelopveld (bv. `"reviewer": "MARKEER-ENVELOP"`): het geschreven sjabloon bevat geen enkele van die markeerteksten, en rol, `wanneer`, fasen en items blijven. Hetzelfde met een plan uit een versleuteld bestand waarvan het onbekende envelopveld in `extra` zit: het sjabloon heeft geen `extra` en, onversleuteld of versleuteld bewaard (na ontsleutelen gecontroleerd), geen markeertekst. Een plan uit de fixture `geldig/sjabloon-met-persoonsgegevens` heeft al die velden leeg, toont de melding van S2, en de melding en de logs bevatten geen markeertekst. Een plan uit de fixture `geldig/sjabloon-met-onbekende-velden`: (a) het plan in het geheugen en (b) het plan na bewaren, na Word-export en na samenvoegen met een ander plan bevatten geen enkel onbekend veld en geen markeertekst; de app toont de melding over onbekende velden; die melding, de logs en het diagnoserapport bevatten geen veldnaam en geen markeertekst; het sjabloonbestand is byte-gelijk gebleven. Dezelfde controles met de fixture `geldig/sjabloon-versleuteld-met-onbekende-velden`: na het ontsleutelen bevat het nieuwe plan geen `extra` en geen markeertekst uit `extra` of uit de payload, ook niet na bewaren (onversleuteld en versleuteld) en na samenvoegen. Een sjabloon met `schemaVersion` 2 geeft `nieuwere-payload` en er ontstaat geen plan.
11. **PDF-metadata:** een PDF en een dossier-PDF van een plan met voornaam `Robinmarker`, achternaam `Peetersmarker` en een contactpersoon met naam en telefoon als markeertekst, met **alle** vinkjes van het afdrukvenster aan: het info-woordenboek heeft `/Title` exact "Signaleringsplan"; `/Subject`, `/Keywords` en `/Author` ontbreken of bevatten geen markeertekst, en ook de XMP-metadata (als die er is) bevat er geen. Test op de bytes van de PDF, niet op de invoer van de generator.
12. **Klare kopie van een plan uit een versleuteld bestand (§5.4):** open een versleuteld plan, herlaad de app (en apart: open een nieuw tabblad), en probeer elke uitvoer van de lijst in §5.4 (afdruk, PDF, dossier-PDF, Word, onversleuteld "Bewaren als", "Kopie voor iemand buiten het team"): elke uitvoer vraagt de bevestiging, en "Annuleren" maakt geen bestand en geen afdruk. Na een opmerking plaatsen blijft dat zo. Met een meta die niet te lezen is (gemockte fout) vraagt de app de bevestiging ook (fail-closed). Een gewoon onversleuteld plan vraagt geen bevestiging.
13. **Modus `shared` en downloads (§5.4):** in de modus `shared` stelt elke download (PDF, Word, `.binnenzak` onversleuteld en versleuteld) een naam voor zonder de markeernaam `Robinmarker`, en toont eerst de waarschuwing over de map Downloads; "Annuleren" maakt geen bestand. Bij een plan uit een versleuteld bestand verschijnt één venster met beide teksten. In de modus `personal` verschijnt de waarschuwing niet. Wisselen van weergave in de modus `shared` schrijft niets in `localStorage`, `sessionStorage` of IndexedDB (gespiede opslag).
14. **`tel:`-link per toestel (§5.2):** met een gemockte `matchMedia` geeft alleen "coarse en geen fine pointer" een link; met een muis is het gewone tekst. `telLinks: "altijd"` geeft altijd een link, `"nooit"` nooit, en een ontbrekende of onbekende waarde gedraagt zich als `"touch"`.
15. **Word-import:** een `.docx`-fixture met vet, cursief, `w:b w:val="0"`, onderstreping, kleur, een lijst met twee niveaus, een genummerde lijst, een item van 400 tekens en een telefoonnummer geeft een voorstel met `strong` en `em` waar directe opmaak stond (niet bij `w:val="0"`), geen onderstreping of kleur, de diepere lijstpunten als `ul` in het item ervoor, de genummerde lijst als items, het lange item ingekort op een woordgrens met de markering "Ingekort" en geldige, gesloten HTML, en **geen** contactpersoon (het nummer staat als tekst in een item of in "Niet ingedeeld"). Elk item is gelijk aan zijn eigen uitvoer door de sanitizer.

### 11.5 Afdruk, presentatie en toegankelijkheid (#182, #183, #189)

1. Met het lange plan (met opsommingen en vet) op A4 en A3, liggend en staand: geen tekst kleiner dan het minimum van §6.3, ook niet in `strong`, `em` of een opsomming in een item; niets afgekapt; geen fasekop alleen onderaan een pagina; de inspringing van een opsomming in een item is hoogstens 1 em en het opsommingsteken verschilt van dat van de items.
2. Elke fase heeft in de afdruk een naam, een volgnummer, een pictogram en een patroonklasse, los van de kleur.
3. `tokens.test.ts`: de contrastwaarden van §7.2 halen hun drempel.
4. Presentatie: geen tekst onder 22 CSS-px, ook niet in opmaak; live-regio kondigt de fase aan.
5. axe zonder schendingen op bord, leesversie en editor; geen horizontale scroll op 360 px.
6. **Weergave:** een plan met `view: "leesversie"` opent op een breed scherm in de leesversie en drukt af als leesversie; met `view: "bord"` of zonder `view` als bord (met de terugval van §6.3); de poster is altijd het bord en de Word-export altijd de leesversie. Op 360 en 599 px toont de app de leesversie zonder keuzeknoppen, ook bij `view: "bord"`; bewaren vanaf die breedte schrijft `view` ongewijzigd terug (ook een ontbrekend `view` blijft ontbreken); terug naar 600 px toont weer het bord. Een alleen-lezen plan laat wisselen toe op het scherm, maar het bestand verandert niet.

## 12. ADR's

- Deze spec **past geen aanvaarde ADR aan** en wijkt er niet van af. Ze vult ADR-0003 in voor een nieuwe `app` (wat punt 2 voorziet), volgt ADR-0012 en ADR-0016 voor de versleuteling, ADR-0006 en #23 voor het samenvoegen, ADR-0015 en B-30 voor de recente documenten, en ADR-0003 punt 9 en B-22 voor de SharePoint-metadata (alleen app, titel en laatst gewijzigd).
- **Te controleren door de reviewer:** S1 (§3.8) laat onbekende velden (payload en envelop, ook `extra` van ADR-0016) weg bij "Bewaren als sjabloon", en S2 laat onbekende velden (payload en envelop, ook `extra`) weg bij het maken van een plan uit een sjabloon. Deze spec leest ADR-0003 punt 5 ("onbekende velden blijven behouden bij opslaan") als een regel voor het bewaren van hetzelfde document, niet voor het maken van een nieuw, afgeleid document met een nieuwe `id`. Vindt de reviewer of de PO dat een afwijking, dan komt er een nieuwe ADR met status "Voorgesteld", en worden S1 en S2 tot dan "weigeren als er onbekende velden zijn" (bij S2: geen plan maken uit dat sjabloon, met de melding van S2). Behouden is in geen geval de terugvaloptie, want dan verspreidt een onzichtbaar veld zich over alle plannen uit het sjabloon.
- S2 wijkt af van `bestandsformaat.md` §2.4 (een spec, geen ADR), en alleen voor `app: "signaleringsplan"`. Voor Gezinsplan blijft §2.4 ongewijzigd; dat de Gezinsplan-lezer onbekende velden uit een sjabloon wel meeneemt, valt buiten dit issue.
- De regels voor downloads in de modus `shared` (§5.4: neutrale bestandsnaam en waarschuwing) vullen ADR-0007 punt 3 aan voor wat de app niet kan wissen. Ze maken niets losser en zijn dus geen afwijking.
- P1 en P2 (§5.1) maken de privacyregels strenger dan ADR-0003 punt 9 en B-22 toelaten (minder metadata bij een versleuteld bestand), in lijn met ADR-0012. Dat is geen afwijking. De kolom "app" bij een versleuteld bestand (§13.1 vraag 11) valt binnen de kolommen die ADR-0003 punt 9 noemt.
- **`view`** (§13.1 vraag 6) zit vanaf het begin in `schemaVersion` 1. Er is dus geen migratie nodig, anders dan bij Gezinsplan (v3 → v4). Een latere derde weergave vraagt wel een nieuwe `schemaVersion`, volgens ADR-0003 punt 4, zoals `bestandsformaat.md` §4 voor Gezinsplan uitlegt.
- **Regel W** (§4.2: de recentste weergave wint) is geen afwijking van ADR-0006: die ADR laat de gebruiker kiezen bij een conflict **in de inhoud**. De weergave is geen inhoud; B-56 besliste hetzelfde voor Gezinsplan.
- **HTML in items** (§3.3.1) volgt ADR-0001 (geen URL in een item, dus geen verzoek naar buiten bij het tonen) en ADR-0003 punt 6 (geen externe bronnen). Het is geen nieuwe beslissing: Gezinsplan bewaart al HTML met dezelfde sanitizer.
- **Sanitizer en editor naar `packages/`** (§3.10) volgt B-61. B-61 noemt ze niet bij naam; dat ze erbij horen, volgt uit "geen gekopieerde code tussen apps".
- Wat **wel** een nieuwe ADR zou vragen, en daarom hier niet gebeurt: een extra SharePoint-metadatakolom zoals "volgende evaluatie" (ADR-0003 punt 9 noemt de kolommen), een overzicht van plannen over cliënten heen op een server (ADR-0001), of een invoegtoepassing voor Word (#194).

## 13. Beslissingen, open vragen en wat we niet weten

### 13.1 Beslist door de PO (2026-12-16)

De PO beantwoordde in de chat de vragen hieronder, met hun oorspronkelijke nummer. De antwoorden zijn in de hele spec verwerkt.

1. **Strikte samenvoegregel** (§4.3): "nooit automatisch" geldt voor **alle fasen en de contactpersonen**, niet alleen voor rood. (Het voorstel.)
2. **Items in een fase** (§2.3, §3.3.1): **beperkte opmaak** (vet, cursief, één niveau opsomming), geen platte tekst. Gevolgen: het veld heet `item.html` en bevat een subset van HTML die altijd door de sanitizer gaat (profiel `beperkt`, §3.3.1); de limiet van 300 telt de **zichtbare** tekst en is een editorlimiet, het schema begrenst de HTML op 600 tekens (§3.3, §3.4); samenvoegen vergelijkt de gesaneerde HTML, een verschil in alleen de opmaak is ook een conflict (§4.2, §4.4 voorbeelden 10 en 11); de Word-export houdt vet, cursief en opsommingen (§8.1) en de Word-import vet, cursief en lijsten (§8.2); de afdruk bewaakt de leesbaarheid (§6.3); sanitizer en editor verhuizen naar `packages/` (§3.10, B-61). Dit wijkt niet meer af van de tekst van #180.
3. **Contactgegevens op de poster en de gewone afdruk** (§5.3): standaard de rol en "wanneer bellen"; naam en telefoonnummer pas na een keuze per afdruk. (Het voorstel; zo leest deze spec B-63.)
4. **Dossier-PDF** (§5.3): standaard **volledig**, dus met achternaam en naam en telefoonnummer van de contactpersonen, **zonder foto**. Met de bevestiging voor een klare kopie waar die geldt (§5.4).
5. **Bestandsnaam** (§5.1): een onversleuteld bestand krijgt de voornaam in de voorgestelde naam, zoals Gezinsplan. Een versleuteld bestand (P1) en de modus `shared` (§5.4) krijgen een neutrale naam.
6. **Weergave** (§3.3, §4.2, §6.1): de keuze bord of leesversie **wordt in het plan bewaard**, zoals B-56. Veld `view` (`bord` of `leesversie`, standaard `bord`, een onbekende waarde valt weg); bij samenvoegen wint de recentste keuze (regel W); een wissel geeft geen geschiedenisregel en maakt niemand auteur (zoals PR #164). Een smartphone (< 600 px) toont altijd de leesversie en wijzigt het veld niet.
7. **Word-import** (§8.2): contactpersonen worden **niet** automatisch herkend. (Het voorstel.)
11. **SharePoint-kolom "app"** (§5.1 P2): mag ook bij een versleuteld bestand ingevuld worden. De titel blijft leeg. (Het voorstel.)
12. **Onbekende velden in een sjabloon** (§3.8 S1 en S2, §12): **weglaten**, met een melding, bij "Bewaren als sjabloon" en bij een plan uit een sjabloon. (Het voorstel.)

### 13.2 Open vragen

Nog niet beantwoord. De vragen 8 tot 10 zitten **niet in v1**; de spec gaat ervan uit dat ze niet gebouwd worden tot de PO anders beslist.

8. **"Welke cliënten hebben nog geen plan?"** Niet in v1. Kan niet zonder server (ADR-0001). Een opt-in kolom "volgende evaluatie" in SharePoint zou een overzicht in SharePoint zelf mogelijk maken, maar vraagt een nieuwe ADR (§12). Wil de PO dat later onderzoeken?
9. **Status "besproken met de cliënt"** (datum en met wie): niet in v1. Gewenst in een volgende `schemaVersion`?
10. **Pictogrammen of foto's per signaal** (voor cliënten die niet lezen): niet in v1; zou de grootte en de afdruk sterk veranderen.
13. **`tel:`-links** (§5.2): standaard alleen klikbaar op een touchtoestel, met een instelling `telLinks` voor de organisatie (voorstel), of overal klikbaar, of nooit? Op een desktop geeft een klik het nummer van een derde door aan Teams, Skype of een softphone. Deze vraag kreeg op 2026-12-16 geen antwoord; tot dan geldt het voorstel.
14. **Word-export en contactpersonen** (nieuw, volgt uit vraag 3 en 4): de Word-export volgt nu de standaard van de gewone afdruk (rol en "wanneer bellen", §8.1). Een .docx gaat in de praktijk vaak naar het dossier. Moet ze de standaard van de dossier-PDF volgen (volledig, zonder foto)? Voorstel: de standaard van de gewone afdruk houden, want een .docx wordt makkelijker doorgestuurd en bewerkt dan een PDF, en de vinkjes laten toch alles toe.
15. **Planning van §3.10** (nieuw): wordt het verhuizen van sanitizer en editor naar `packages/` een eigen issue (naast #172 tot #174) of de eerste stap van #180? Voorstel: een eigen issue, omdat het Gezinsplan raakt en zijn eigen review vraagt.

### 13.3 Wat we niet weten

- **Leesbaarheid op afstand.** De minima van §6.3 (10 pt op A4, 14 pt op A3) zijn gebaseerd op gangbare richtlijnen voor gedrukte tekst, niet op een meting in een leefgroep. Of 300 tekens per item en 20 items per lijst een poster nog leesbaar houden, moet de pilot tonen. Een kortere limiet (bv. 150 tekens) is een mogelijke bijsturing; dat kan binnen versie 1 alleen in de editor, niet in het schema.
- **Het design.** Er is nog geen ontwerp voor het bord. Kleurwaarden en patronen zijn een voorstel dat de contrastdrempels haalt; het design kan ze vervangen zolang §7.2 gehaald wordt.
- **Het samenvoegscherm van #23** bestaat nog niet, en ook niet hoe het de basis bewaart. Deze spec levert regels, geen scherm. Ontbreekt in #23 iets (bv. "geen voorselectie" of "geen bulkkeuze" per soort conflict), dan zet #176 dat als comment op #23.
- **Merknamen.** "Signaleringsplan" is beslist (B-59). De standaardnamen van de fasen (Groen, Oranje, Rood) en de lijstkoppen zijn algemene termen; een juridische controle is niet gebeurd (Q-04).
- **Namen in vrije tekst van een sjabloon.** S1 en S2 (§3.8) wissen de velden die voor namen en nummers bedoeld zijn, maar niet een naam die iemand in een item, een fasenaam of `wanneer` typte ("Bel mama Els"). Dat kan de app niet betrouwbaar herkennen; de bevestiging bij "Bewaren als sjabloon" wijst erop. Restrisico voor de DPIA (#191).
- **Touchdetectie.** `pointer: coarse` en `any-pointer: fine` (§5.2) zeggen iets over het invoertoestel, niet over welke app `tel:` afhandelt. Een tablet met een softphone als standaard krijgt dus toch een link. Of dat in de praktijk voorkomt, weten we niet; de instelling `telLinks: "nooit"` dekt het af.
- **Word-bibliotheek.** Welke bibliotheek #192 en #193 gebruiken, en of één bibliotheek beide kan, is niet onderzocht. Ook niet of ze lijsten op niveau 1 en `w:b`/`w:i` zonder omwegen schrijft en leest.
- **Vet en cursief uit Word-stijlen.** De import volgt alleen directe opmaak op een run (§8.2). Hoeveel plannen in Word vet via een stijl zetten, weten we niet; de pilot moet tonen of dat volstaat.
- **Cursief op afstand.** Of langere cursieve stukken op een poster op 2 tot 3 meter leesbaar blijven, is niet gemeten (§6.3).
- **Opmaak en de limiet van 600.** De limiet van 600 tekens HTML is berekend op wat de editor schrijft (§3.3.1). Of begeleiders hem in de praktijk raken (veel losse vette woorden), moet de pilot tonen. Verhogen kan binnen v1 niet zonder het schema te wijzigen; verlagen alleen in de editor.
- **"Recentste" bij de weergave** (§4.2 regel W) steunt op de envelop-`updatedAt`, die bij elke bewerking verandert, niet alleen bij een wissel van weergave. Wie als laatste iets anders bewerkte, wint dus de weergave, ook als de andere kant later van weergave wisselde. Dat is aanvaardbaar omdat het om weergave gaat, niet om inhoud, en het gebeurt alleen als beide kanten de weergave wijzigden of als er geen basis is.

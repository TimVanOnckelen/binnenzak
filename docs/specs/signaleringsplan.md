# Spec: Signaleringsplan (inhoud, payload, ID's, samenvoegen, afdruk en privacy)

- **Status:** Ontwerp, bij [#171](https://github.com/TimVanOnckelen/binnenzak/issues/171). Wacht op goedkeuring door de PO (comment op de PR). Voorstellen die een beslissing van de PO vragen, zijn gemarkeerd met *(voorstel aan de PO)* en staan ook in §13.
- **Gebruikt door:** schema en fixtures (#175), ID's en samenvoegen (#176), skelet (#177), geschiedenis, opmerkingen en diagnose (#178), editor (#180), contactpersonen (#181), afdruk en poster (#182), presentatie (#183), dossier-PDF (#184), startsjablonen (#185), gedeeld toestel (#188), toegankelijkheid (#189), e2e (#190), DPIA (#191), Word-export (#192) en Word-import (#193). Samenvoegscherm: #23. Epic: #195.
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md), [ADR-0004](../adr/0004-versleuteling-toestelsleutel-en-passkey.md), [ADR-0006](../adr/0006-samenwerken-asynchroon-via-organisatiecloud.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [ADR-0012](../adr/0012-versleuteld-bestand-verbergt-history-comments-lock.md), [ADR-0015](../adr/0015-bestandshandles-recente-documenten.md), [ADR-0016](../adr/0016-onbekende-envelopvelden-bij-versleuteld-bestand.md); B-01, B-02, B-06, B-07, B-09, B-16, B-18, B-19, B-20, B-22, B-24, B-30, B-35, B-54, B-55, B-57 en B-58 tot B-65. Bij twijfel wint een aanvaarde ADR. **Deze spec past geen ADR aan en vraagt geen nieuwe ADR** (§12).
- **Licentie:** §2 en §3 (het inhoudsmodel en de payload) horen bij de open bestandsspec en vallen onder CC BY 4.0, zoals [`bestandsformaat.md`](bestandsformaat.md) (B-21).

De woorden **moet**, **mag** en **mag niet** zijn normatief.

## 0. Samenvatting

- Een signaleringsplan is een `.binnenzak`-bestand met `app: "signaleringsplan"` en een eigen payload vanaf **`schemaVersion` 1** (ADR-0003, B-20). Geen nieuwe `formatVersion`, geen nieuw envelopveld.
- Het plan heeft een **plankop** (voornaam of koppelwoord, optioneel achternaam en foto, datum opgesteld, volgende evaluatie, wie het opstelde), **1 tot 6 fasen** en een lijst **contactpersonen** voor het hele plan.
- Een nieuw plan heeft drie fasen: **groen, oranje, rood** (B-62). Fasen zijn toe te voegen, te hernoemen, te herordenen en te verwijderen, met minstens één. Elke fase heeft een **toon** uit een vaste reeks van zes, en elke toon heeft een kleur, een pictogram (vorm) en een patroon (§7).
- Per fase vier lijsten met korte **platte tekst**: signalen, wat begeleiders doen, wat begeleiders niet doen, en triggers. Geen HTML in de payload *(voorstel aan de PO)*.
- Alles staat in de payload. In een versleuteld bestand is dat dus allemaal ciphertext; leesbaar blijven alleen de velden van ADR-0012 punt 2 (§3.6).
- Samenvoegen gebeurt per stabiele ID, drieweg tegen de gemeenschappelijke basis (ADR-0006, #23). Een conflict in een **fase of contactpersoon wordt nooit automatisch opgelost**: geen voorselectie en geen keuze "alles van mij" (§4.3). Dat geldt voor elke fase, niet alleen voor rood, omdat "rood" met vrije fasen niet meer betrouwbaar te herkennen is *(voorstel aan de PO)*.
- Namen, telefoonnummers en de voornaam komen **nooit** in `document.title`, de recente-documentenlijst, het diagnoserapport, een log, een foutmelding of een geschiedenisregel (§5).
- Afdruk: standaard **A4 liggend**, poster **A3 liggend** plus een vector-PDF. Minimale tekst **10 pt op A4 en 14 pt op A3**, presentatie minstens **16,5 pt** (22 CSS-px) (§6).
- Geen nieuwe dependency in deze spec. Word-export en -import (B-65) krijgen een bibliotheek die in hun eigen PR gemotiveerd wordt (§8).

## 1. Begrippen

| Woord | Betekenis |
|---|---|
| Plan | De payload van één signaleringsplan voor één cliënt. |
| Plankop | Gegevens over het plan zelf: naam van de cliënt, data, opsteller, foto (`kop`). |
| Fase | Een toestand van de cliënt, bv. groen (rustig), oranje (spanning), rood (crisis). Volgorde = volgorde in `fasen[]`, van rustig naar crisis. |
| Toon | De vaste visuele identiteit van een fase: kleur, pictogram en patroon (§7). Eén van `groen`, `oranje`, `rood`, `blauw`, `paars`, `grijs`. |
| Lijst | Een van de vier lijsten van een fase: `signalen`, `doen`, `nietDoen`, `triggers`. |
| Item | Eén regel in een lijst: een korte platte tekst met een eigen ID. |
| Contactpersoon | Iemand die gebeld kan worden: naam, rol, telefoonnummer, wanneer bellen, en in welke fasen. |
| Bord | De hoofdweergave: de fasen naast elkaar in gekleurde vlakken (§6.1). |
| Leesversie | De fasen onder elkaar, als één doorlopende tekst (§6.1). Ook de weergave op smartphone. |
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
- **Items zijn platte tekst**, één regel of een korte alinea, hoogstens 300 tekens. Geen vet, geen opmaak, geen links, geen afbeeldingen. *(Voorstel aan de PO.)* Waarom: de lijst zelf is de opmaak; platte tekst is veilig zonder sanitizer, eenvoudig samen te voegen, en gaat zonder verlies naar PDF en Word. Het editor-issue (#180) noemde vet en lijsten via `RichText`; dat vervalt met dit voorstel. Geplakte tekst uit Word wordt omgezet naar platte tekst, één item per alinea of lijstpunt.
- Hoogstens **20 items per lijst** in de editor.

### 2.4 Contactpersonen

- Eén lijst voor het hele plan, met per contactpersoon de fasen waarin hij getoond wordt (`faseIds`). Zo staat een telefoonnummer maar één keer in het plan, en is het in oranje en rood altijd hetzelfde.
- Velden: **rol** (verplicht, mag leeg; bv. "Coördinator van wacht", "Mama"), **naam** (optioneel), **telefoonnummer** (optioneel), **wanneer bellen** (optioneel, vrije tekst).
- Dataminimalisatie: de hulptekst raadt aan een rol te gebruiken waar een naam niet nodig is ("Nachtdienst" in plaats van een naam).
- Hoogstens **20 contactpersonen** in de editor.
- Een contactpersoon wordt nooit aangevuld uit een adresboek, de Microsoft Graph of de browser (`autocomplete="off"` op de velden).

### 2.5 Wat bewust niet in het model zit (v1)

Een status "besproken met de cliënt", pictogrammen of foto's per item, een vrij tekstveld "over mij", en een eigen kleur buiten de zes tonen. Zie §13.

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
  "fasen": [
    {
      "id": "6f1d2c3a-0000-4000-8000-000000000010",
      "naam": "Groen", "toon": "groen", "omschrijving": "Rustig",
      "signalen": [ { "id": "6f1d2c3a-0000-4000-8000-000000000011", "tekst": "Neuriet tijdens het eten" } ],
      "doen": [], "nietDoen": [], "triggers": []
    },
    { "id": "…", "naam": "Oranje", "toon": "oranje", "omschrijving": "Spanning", "signalen": [], "doen": [], "nietDoen": [], "triggers": [] },
    { "id": "…", "naam": "Rood", "toon": "rood", "omschrijving": "Crisis", "signalen": [], "doen": [], "nietDoen": [], "triggers": [] }
  ],
  "contacten": [
    {
      "id": "6f1d2c3a-0000-4000-8000-000000000020",
      "rol": "Coördinator van wacht", "naam": "", "telefoon": "+32 470 00 00 00",
      "wanneer": "Als de time-out niet helpt", "faseIds": ["…id van rood…"]
    }
  ]
}
```

### 3.3 Velden

"Tekens" = Unicode-codepunten na NFC. Elke string mag geen besturingstekens bevatten (U+0000–U+001F en U+007F), behalve `\n` in `tekst`, `omschrijving` en `wanneer`.

| Pad | Type | Verplicht | Editorlimiet | Schemalimiet | Regels |
|---|---|---|---|---|---|
| `kop` | object | ja | | | |
| `kop.id` | UUID | ja | | | Doel voor opmerkingen (`nodeId`) op de plankop. |
| `kop.voornaam` | string | ja | 60 | 60 | Mag leeg. |
| `kop.achternaam` | string | nee (standaard `""`) | 80 | 80 | |
| `kop.foto` | string of `null` | nee (standaard `null`) | | 1 afbeelding | Alleen `data:image/(png\|jpeg\|webp);base64,…`, verkleind tot 1600 px (ADR-0003 punt 6). Geen URL, geen SVG, geen gif. |
| `kop.opgesteldOp`, `kop.evaluatieOp` | string of `null` | nee (standaard `null`) | | | `^\d{4}-\d{2}-\d{2}$`, een bestaande kalenderdatum. Geen tijd, geen tijdzone. |
| `kop.opgesteldDoor` | string | nee (standaard `""`) | 120 | 120 | |
| `fasen[]` | array van fase | ja | 1 tot 6 | **1 tot 12** | Volgorde = volgorde van de fasen. |
| `fase.id` | UUID | ja | | | Uniek in het hele bestand. |
| `fase.naam` | string | ja | 1 tot 40 | 0 tot 40 | Een lege naam is geldig; de app toont dan "Fase n". |
| `fase.toon` | string | ja | | | `enum`: `groen`, `oranje`, `rood`, `blauw`, `paars`, `grijs`. |
| `fase.omschrijving` | string | nee (standaard `""`) | 200 | 200 | |
| `fase.signalen[]`, `.doen[]`, `.nietDoen[]`, `.triggers[]` | array van item | ja | 0 tot 20 | **0 tot 40** | |
| `item.id` | UUID | ja | | | Uniek in het hele bestand. |
| `item.tekst` | string | ja | 300 | 300 | Platte tekst. Mag leeg (de editor ruimt lege items op bij het verlaten van het veld; de lezer aanvaardt ze). |
| `contacten[]` | array van contactpersoon | ja | 0 tot 20 | **0 tot 40** | |
| `contact.id` | UUID | ja | | | Uniek in het hele bestand. |
| `contact.rol` | string | ja | 80 | 80 | Mag leeg. |
| `contact.naam` | string | nee (standaard `""`) | 80 | 80 | |
| `contact.telefoon` | string | nee (standaard `""`) | 30 | 30 | `^[+0-9 ()./-]*$`. Geen letters, dus ook geen `javascript:` of `tel:`. |
| `contact.wanneer` | string | nee (standaard `""`) | 200 | 200 | |
| `contact.faseIds[]` | array van UUID | ja | | 0 tot 12, uniek | Een ID die naar geen fase verwijst (verweesd), is geldig: de lezer aanvaardt hem, de weergave negeert hem, en een gewoon bewaren schrijft hem ongewijzigd terug. Alleen het resultaat van een samenvoeging ruimt hem op (§4.2 regel C3). |

Waarom twee limieten: samenvoegen maakt een unie. Twee geldige versies met elk 20 items in dezelfde lijst kunnen samen 40 geven, en 6 + 6 nieuwe fasen samen 12. Het schema aanvaardt dat, zodat samenvoegen nooit een ongeldig bestand oplevert en er geen aparte "te veel"-conflicten nodig zijn. De editor laat pas opnieuw toevoegen als het aantal onder de editorlimiet zakt, en zegt dat zichtbaar. Tekstlimieten zijn in beide gelijk: samenvoegen plakt nooit teksten aan elkaar.

### 3.4 Grootte (B-19, B-35)

De schatting hangt af van welke limiet je neemt. Gemeten op een volledig gevuld plan zonder foto, `history` en `comments`, geschreven zoals `bestandsformaat.md` §1 voorschrijft (`JSON.stringify(…, null, 2)`, UTF-8):

| Limiet | Wat | Alleen ASCII | Tekst met `é` (2 bytes) | Tekst met emoji (4 bytes) |
|---|---|---|---|---|
| **Editorlimiet** | 6 fasen, 20 items per lijst van 300 tekens (480 items), 20 contactpersonen | ± 0,22 MB | ± 0,37 MB | ± 0,68 MB |
| **Schemalimiet** | 12 fasen, 40 items per lijst van 300 tekens (1920 items), 40 contactpersonen | ± 0,84 MB | ± 1,4 MB | ± 2,6 MB |

- Een plan dat iemand in de editor maakte, blijft dus met gewone tekst onder ongeveer 0,5 MB. Een plan aan de schemalimieten (alleen mogelijk na samenvoegen) kan tot ongeveer 2,6 MB gaan.
- Versleuteld komt daar ongeveer een derde bij (base64 van de ciphertext): aan de schemalimiet, in het slechtste geval, ongeveer 3,5 MB.
- `history` en `comments` groeien los van de limieten van §3.3 en zitten niet in deze schatting.
- Zonder foto haalt geen enkel plan aan de schemalimieten de waarschuwingsdrempel van 5 MB. Een test of fixture mag dus geen grootte-assertie van 0,5 MB zetten op `geldig/` "12 fasen en 40 items"; de verwachting is "onder 5 MB, geen melding `groot`".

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
  - Vóór het bewaren toont de app een bevestiging met de vaste tekst: "Naam, foto, data en namen en nummers van contactpersonen gaan niet mee in het sjabloon. Kijk de signalen en afspraken na op namen." De tekst van de items, fasen en `wanneer` kan de app niet automatisch opschonen (restrisico, §13).
- **S2. Lezer (plan uit een sjabloon).** Een sjabloon kan ook buiten de app gemaakt of aangepast zijn. Bij het maken van een plan uit een bestand met `kind: "template"` zet de app dezelfde velden van S1 op hun lege waarde, **vóór** de gebruiker iets ziet. Was er minstens één niet leeg, dan meldt de app (zonder de waarden te tonen of te loggen): "Dit sjabloon bevatte persoonsgegevens. Die zijn niet overgenomen." Het sjabloonbestand zelf verandert niet (de app schrijft er niet naar).
  - **Onbekende velden** in het sjabloon gaan **niet** mee naar het nieuwe plan: niet in de payload (op elk niveau: payload, `kop`, fase, item, contactpersoon) en niet in de envelop. "Envelop" omvat bij een versleuteld sjabloon ook de onbekende envelopvelden die na het ontsleutelen uit `extra` komen (ADR-0016): het nieuwe plan neemt `extra` niet over. Het nieuwe plan wordt, net als bij S1, opgebouwd uit alleen de bekende velden van §3.3. Dit is een aanvulling op `bestandsformaat.md` §2.4 ("de payload en onbekende velden blijven"), die voor Signaleringsplan niet geldt. Waarom: een sjabloon met `schemaVersion` 1 kan geen onbekende velden van een nieuwere versie bevatten die de app nodig heeft (een sjabloon met `schemaVersion` > 1 geeft `nieuwere-payload`, §10, en daaruit maakt de app **geen** plan). Een onbekend veld in een sjabloon van versie 1 komt dus van een bewerking buiten de app (teksteditor, script) in een gedeelde map (B-18). De app toont onbekende velden niet (§3.5), dus geen begeleider kan zien of er een naam of nummer in staat, en ADR-0003 punt 5 zou het bij elk bewaren van het plan opnieuw meenemen, naar de map van elke cliënt die een plan uit dat sjabloon krijgt. Weglaten is de enige plek waar dat nog tegen te houden is (dataminimalisatie, ADR-0001, B-18, B-22). Zie §12.
  - Was er minstens één onbekend veld, dan meldt de app (zonder namen of waarden van die velden te tonen of te loggen; het diagnoserapport bevat hoogstens het aantal, B-16): "Dit sjabloon bevatte gegevens die Signaleringsplan niet kent. Die zijn niet overgenomen." Beide meldingen kunnen samen verschijnen.
- Een sjabloon met niet-lege persoonsvelden is **geen** `ongeldig` bestand: weigeren zou een organisatie met zo'n sjabloon blokkeren, terwijl S2 het risico al wegneemt.

### 3.9 Schema en waar de code komt

- `packages/core/schema/signaleringsplan/payload.v1.schema.json` (JSON Schema 2020-12, `$id` `urn:binnenzak:schema:signaleringsplan:payload:v1`, `$comment` met `CC-BY-4.0`).
- Runtime-validatie handgeschreven in TypeScript in de app (`apps/signaleringsplan/src/format/`), zoals Gezinsplan; Ajv alleen in tests (`bestandsformaat.md` §8 punt 2).
- Een bestand dat het schema van §3.3 schendt, wordt geweigerd met `ongeldig` (geen stille correctie), behalve de toleranties die §3.3 noemt (lege naam, lege tekst, verweesde `faseIds`, dubbele toon).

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
- **A3.** Beide kanten wijzigden het verschillend: **conflict**, de gebruiker kiest "mijn versie" of "de andere versie". Nooit "de recentste wint": er komt geen tijdstempel per veld.
- **A4.** Geen gemeenschappelijke basis: elk verschil is een conflict, ook "staat alleen aan één kant" (dan: behouden of weglaten).
- **A5.** Verschillende velden van hetzelfde onderdeel zijn verschillende waarden: een tekstwijziging aan de ene kant en een verplaatsing aan de andere is geen conflict.

| Veld of lijst | Regel |
|---|---|
| `kop.voornaam`, `.achternaam`, `.opgesteldOp`, `.evaluatieOp`, `.opgesteldDoor` | Elk een eigen scalair: A1 tot A3. |
| `kop.foto` | Scalair, vergeleken op de volledige string. Bij een conflict toont het scherm beide foto's klein. "Geen foto" is ook een waarde. |
| `fase.naam`, `fase.toon`, `fase.omschrijving` | Elk een scalair: A1 tot A3. |
| `fasen[]` (bestaan) | **F1.** Nieuw aan één kant: toegevoegd. Nieuw aan beide kanten (andere ID's): beide toegevoegd, ook als dat meer dan 6 fasen of een dubbele toon geeft (§2.2, §3.3). **F2.** Verwijderd aan één kant en aan de andere kant niets gewijzigd in de fase, haar items of verwijzende contactpersonen: verwijderd. **F3.** Verwijderd aan één kant, en aan de andere kant iets gewijzigd in de fase of in een van haar items (ook een item toegevoegd of erin geplaatst): **conflict** "Fase behouden met de wijzigingen" of "Fase verwijderen". |
| `fasen[]` (volgorde) | **V1.** Alleen één kant wijzigde de onderlinge volgorde van de fasen die beide kanten nog hebben: die volgorde. **V2.** Beide kanten verschillend: **conflict** "volgorde van mij" of "volgorde van de andere", één keuze voor de lijst. **V3.** Nieuwe fasen komen na de fase die er in hun eigen versie vóór stond, of vooraan als er geen is. |
| Items (bestaan) | Zoals F1 tot F3 per item: toegevoegd, verwijderd, of **conflict** bij "verwijderd tegenover gewijzigd" (wijzigen = tekst gewijzigd of verplaatst). |
| `item.tekst` | Scalair: A1 tot A3. Geen samenvoegen binnen een tekst. |
| Item (plaats) | De plaats van een item is het paar (fase-ID, lijst). Verplaatst aan één kant: A1. Naar verschillende plaatsen aan beide kanten: **conflict** "plaats". Staat de doelfase na samenvoegen niet meer, dan is dat een F3-conflict op die fase. |
| Items (volgorde binnen een lijst) | V1 tot V3, per lijst. |
| `contacten[]` (bestaan, volgorde) | Zoals fasen en items: F1 tot F3 en V1 tot V3. |
| `contact.rol`, `.naam`, `.telefoon`, `.wanneer` | Elk een scalair: A1 tot A3. Rol en telefoon zijn aparte waarden. |
| `contact.faseIds` | Een verzameling, per element drieweg: toegevoegd aan één kant → erbij; weggehaald aan één kant → weg. Nooit een conflict. **C3.** Verwijst een ID in het **resultaat van een samenvoeging** naar geen fase meer, dan laat de samenvoegfunctie hem weg uit dat resultaat. C3 geldt **alleen** bij samenvoegen, niet bij een gewoon bewaren: de schrijver ruimt nooit zelf op. Waarom: een gewoon bewaren moet byte-gelijk terugschrijven wat het las (§11.2 punt 2, ADR-0003 punt 5), en een verweesde ID is onschuldig (§3.3). |
| Onbekende velden op een onderdeel | Die van mijn versie blijven; onbekende sleutels die alleen de andere versie heeft, komen erbij. Een onbekende sleutel met een andere waarde aan beide kanten: mijn versie, zonder conflictvraag (de app mag onbekende velden niet tonen, §3.5). |
| `history`, `comments` | `mergeCollaboration` (collaboration.ts). Een opmerking waarvan het onderdeel na samenvoegen weg is, wordt een wees (`orphanComments`), zoals in Gezinsplan. |

### 4.3 Conflicten in fasen en contactpersonen: nooit automatisch

Het issue vraagt dat een conflict in de fase rood nooit automatisch opgelost wordt. Met vrije fasen (B-62) kan "rood" hernoemd, van toon veranderd of verwijderd zijn. Daarom geldt de regel **voor elke fase en voor de contactpersonen** *(voorstel aan de PO)*:

1. Een conflict (A3, A4, F3, V2, plaats) in een fase, een item of een contactpersoon heeft **geen voorgeselecteerde keuze**.
2. Er is **geen bulkkeuze** ("alles van mij", "alles van de ander") die zulke conflicten meeneemt. Elk conflict vraagt een eigen keuze.
3. Het samenvoegen kan niet afgerond worden zolang een van die conflicten open staat. Annuleren kan altijd; dan verandert er niets.
4. Conflicten in de plankop mogen een voorselectie ("mijn versie") en een bulkkeuze hebben, zoals #23 die voor andere apps voorziet.
5. Er is **geen** voorselectie op basis van de toon. Ook een fase met toon `rood` krijgt geen strengere of lossere behandeling dan een andere fase: de regel is overal dezelfde.

Een eenzijdige wijziging (A1) is geen conflict en wordt ook in deze onderdelen automatisch overgenomen, zoals ADR-0006 voorschrijft. Het samenvoegscherm toont wel een overzicht van wat automatisch overgenomen werd per fase, zodat de begeleider het kan nalezen. Of dat overzicht een aparte bevestiging vraagt, is een vraag voor #23 (§13).

### 4.4 Uitgewerkte voorbeelden

De basis heeft telkens fasen G (groen), O (oranje), R (rood). "A" is mijn versie, "B" de andere.

| # | Basis | A | B | Uitkomst |
|---|---|---|---|---|
| 1 | R.doen = [i1 "Geef ruimte"] | i1 → "Geef ruimte, blijf in de buurt" | R.doen + i2 "Bel de coördinator" | Automatisch: R.doen = [i1 "Geef ruimte, blijf in de buurt", i2 "Bel de coördinator"]. Verschillende onderdelen (A1, F1). |
| 2 | R.doen = [i1 "Geef ruimte"] | i1 → "Geef ruimte (2 m)" | i1 → "Laat niet alleen" | **Conflict** op i1.tekst, zonder voorselectie (§4.3). Samenvoegen wacht op een keuze. |
| 3 | O.signalen = [i3 "Wordt stil"] | i3 verwijderd | i3 → "Wordt stil en trekt zich terug" | **Conflict** F3 op i3: "Behouden met wijziging" of "Verwijderen", zonder voorselectie. |
| 4 | contact c1: telefoon "+32 470 11 11 11", rol "Mama" | c1.telefoon → "+32 470 22 22 22" | c1.rol → "Moeder" | Automatisch: c1 = rol "Moeder", telefoon "+32 470 22 22 22" (A5). |
| 5 | fasen [G, O, R] | fase R hernoemd naar "Crisis" | fase R verwijderd | **Conflict** F3 op R: "Fase behouden met de wijzigingen" of "Fase verwijderen". |
| 6 | fasen [G, O, R], c1.faseIds = [R] | nieuwe fase P (paars) "Herstel" na R; c1.faseIds = [R, P] | O en R van plaats gewisseld: [G, R, O] | Automatisch: fasen [G, R, P, O] en c1.faseIds = [R, P]. Uitleg onder de tabel. |
| 7 | G.naam "Groen" | G.naam → "Goed" | G.naam → "Goed" | Geen conflict (A2). |
| 8 | geen basis (bestand van buitenaf) | i5 in R.doen | i5 ontbreekt | **Conflict** A4: "Behouden" of "Weglaten", zonder voorselectie. |
| 9 | `kop.evaluatieOp` "2027-06-01" | "2027-05-01" | "2027-07-01" | **Conflict** in de plankop, "mijn versie" voorgeselecteerd (§4.3 punt 4). |

Voorbeeld 6 in detail: B wisselde de volgorde, A niet, dus de volgorde van B geldt voor G, O, R (V1): [G, R, O]. P stond in A direct na R, dus komt P direct na R (V3): **[G, R, P, O]**.

## 5. Privacy

### 5.1 Waar mag welk veld komen

"Ja" betekent: mag, onder de voorwaarde in de cel. Alles wat hier niet staat, mag nergens buiten het bestand en de lokale opslag van de app.

| Veld | Bestandsnaam (voorstel) | `document.title` | Recente documenten (B-30) | Diagnoserapport (B-16) | SharePoint-metadata (B-22, opt-in) | Log, foutmelding, geschiedenisregel | Standaardafdruk en poster (B-63) |
|---|---|---|---|---|---|---|---|
| `kop.voornaam` | **Onversleuteld:** ja, als voorstel bij "Bewaren als" en bij PDF- en Word-export *(voorstel aan de PO)*, behalve in de modus `shared` (§5.4). **Versleuteld (`encryption` ≠ `null`): nee**, altijd de neutrale naam (P1) | Nee | Nee (getoond uit het document zelf, §4.3 van `startscherm.md`) | Nee | **Onversleuteld:** ja, als kolom "titel", alleen als de organisatie de metadata aanzet. **Versleuteld: nee** (P2) | Nee | Ja |
| `kop.achternaam` | Nee | Nee | Nee | Nee | Nee | Nee | Nee, alleen na keuze per afdruk |
| `kop.foto` | Nee | Nee | Nee | Nee | Nee | Nee | Nee, alleen na keuze per afdruk |
| `kop.opgesteldOp`, `kop.evaluatieOp` | Nee | Nee | Nee | Nee | Nee *(zie §13, vraag over "evaluatie")* | Nee | Ja |
| `kop.opgesteldDoor` | Nee | Nee | Nee | Nee | Nee | Nee | Ja |
| `fase.naam`, `fase.toon`, `fase.omschrijving` | Nee | Nee | Nee | Nee | Nee | Nee | Ja |
| Items (alle lijsten) | Nee | Nee | Nee | Nee | Nee | Nee | Ja |
| `contact.rol`, `contact.wanneer` | Nee | Nee | Nee | Nee | Nee | Nee | Ja *(voorstel aan de PO, §5.3)* |
| `contact.naam`, `contact.telefoon` | Nee | Nee | Nee | Nee | Nee | Nee | Nee, alleen na keuze per afdruk |
| ID's (UUID's) | Nee | Nee | Envelop-`id` als `key` (B-30) | Nee | Nee | Nee | Nee |
| `app` | Ja ("signaleringsplan" in de standaardnaam) | Ja ("Signaleringsplan") | Ja | Ja (de app-ID) | Ja | Ja | Nee |
| Aantallen (fasen, items, contactpersonen) | Nee | Nee | Nee | Nee | Nee | Nee | n.v.t. |
| Namen van begeleiders (`by` in `history`, `comments`, `lock`) | Nee | Nee | Nee | Nee | Nee | Nee | Alleen in de voettekst van de dossier-PDF, volgens B-57 |

Toelichting:

- **`document.title`** is altijd "Signaleringsplan · binnenzak". Waarom: de tabtitel komt in de browsergeschiedenis, en die wordt bij Chrome en Edge vaak gesynchroniseerd naar Google of Microsoft.
- **Bestandsnaam, onversleuteld:** de standaardnaam bij "Bewaren als" van een onversleuteld bestand en bij een PDF- of Word-export is `<voornaam>-signaleringsplan.binnenzak` (en `.pdf`, `.docx`), zoals Gezinsplan (`bestandsformaat.md` §8 punt 8), met dezelfde opschoning (`[^\p{L}\p{N}_-]+` → `-`). Een lege voornaam geeft `signaleringsplan`. De gebruiker kan de naam wijzigen. In de modus `shared` stelt de app nooit een voornaam voor, ook niet onversleuteld (§5.4). Het alternatief, nooit een naam in de bestandsnaam, is veiliger maar maakt plannen moeilijk terug te vinden. Dat is een keuze voor de PO.
- **P1. Bestandsnaam, versleuteld:** voor elk `.binnenzak`-bestand dat met een wachtwoordzin versleuteld wordt (versleutelde export, en "Bewaren als" van een plan met `encryption` ≠ `null`) is de standaardnaam **altijd** `signaleringsplan-versleuteld.binnenzak`, nooit met de voornaam, ongeacht de keuze van de PO hierboven. Zo volgt deze app `versleuteling.md` §11 punt 10 (`gezinsplan-versleuteld.binnenzak`). Waarom: de bestandsnaam staat leesbaar naast de ciphertext, net als `app` (§3.6); met de voornaam erin weet iedereen met toegang tot de map, zonder wachtwoordzin, voor welke cliënt een signaleringsplan bestaat. Typt de gebruiker zelf een naam, dan is dat haar keuze; de app stelt er geen voor.
- **P2. SharePoint-metadata, versleuteld:** zet de organisatie de metadata aan (B-22), dan vult de app bij een bestand met `encryption` ≠ `null` de kolom "titel" **niet** in (leeg; een bestaande waarde wordt leeggemaakt). De kolommen "app" en "laatst gewijzigd" mogen, omdat `app` en `updatedAt` volgens ADR-0012 toch al leesbaar in de envelop staan. Waarom: de metadata komt in de zoekindex en de lijstweergave van SharePoint, voor iedereen met leesrechten op de bibliotheek, en Microsoft indexeert ze als klare tekst. Een voornaam daar zou net blootleggen wat de versleuteling verbergt. Of bij een versleuteld bestand ook "app" beter wegblijft, is een vraag aan de PO (§13 vraag 11).
- **Recente documenten:** het record van `startscherm.md` §4.1 ongewijzigd, met `app: "signaleringsplan"`, in `binnenzak-recent`. Geen titel, geen bestandsnaam, geen handle (ADR-0015).
- **Diagnoserapport:** dezelfde allowlist als Gezinsplan, met de app-ID en de foutcodes van §9 en §8. Geen aantallen, geen tonen, geen fasenamen.
- **Geschiedenisregels** gebruiken vaste zinnen uit i18n, zonder inhoud: "Plan bewerkt", "Fase toegevoegd", "Fase verwijderd", "Contactpersoon gewijzigd", "Samengevoegd". Nooit de naam van een fase, een item of een contactpersoon. "Plan bewerkt" is de regel die telt voor de auteurs in de PDF (B-57).
- **Opmerkingen** verwijzen met `nodeId` naar `kop.id`, een fase-, item- of contact-ID.

### 5.2 Gegevens van derden: contactpersonen

- Naam en telefoonnummer van een contactpersoon zijn persoonsgegevens van iemand die geen gebruiker is (ouder, voogd, arts). Ze staan alleen in de payload, dus in een versleuteld bestand alleen in de ciphertext, en lokaal alleen versleuteld met de toestelsleutel.
- Geen opzoeking, geen validatie via een dienst, geen netwerkverkeer bij invoeren of tonen. De opmaakcontrole is het patroon van §3.3, lokaal.
- **Wanneer een `tel:`-link** *(voorstel aan de PO, §13 vraag 13)*: een klik op een `tel:`-link geeft het nummer door aan de app die het besturingssysteem daarvoor gekoppeld heeft. Op een smartphone is dat de telefoon-app. Op Windows en macOS is dat vaak Teams, Skype, Phone Link of een softphone van een externe leverancier, die het nummer en het tijdstip in haar eigen cloud kan loggen. binnenzak stuurt zelf niets, maar het nummer van een derde verlaat zo wel de browser, ook bij een klik per ongeluk. Daarom:
  - **Standaard** is het nummer alleen een link op een **touchtoestel** (`matchMedia("(pointer: coarse)")` en geen `(any-pointer: fine)`). Op een toestel met muis of trackpad is het gewone tekst, ook op een laptop met touchscherm.
  - De **organisatie** kan dat wijzigen met één instelling, op dezelfde plaats als de toestelmodus (ADR-0007 punt 2: `config.json` of het beleid in de licentietoken): `telLinks: "touch"` (standaard), `"altijd"` of `"nooit"`. De gebruiker zelf kan het niet wijzigen. Een ontbrekende of onbekende waarde geldt als `"touch"`. De instelling bevat geen inhoud.
  - Hoe de app de instelling leest, hoort bij #181 en #188. Komt er geen instelling, dan blijft het bij de standaard.
- **Opbouw van de `tel:`-link:** waar een link getoond wordt (leesversie en bord **op het scherm**, volgens de regel hierboven), wordt een niet-leeg telefoonnummer een link `tel:<nummer>`, met alleen `+` en cijfers in de `href`. De `href` wordt zo gebouwd, in deze volgorde:
  1. Begint het nummer (na weglaten van spaties vooraan) met `+`, dan wordt elke reeks `(0)` (een `0` tussen haakjes, met eventueel spaties binnen de haakjes) **weggelaten**. Waarom: in de schrijfwijze `+32 (0)470 …` is die nul alleen voor wie binnen het land belt; met de landcode erbij mag ze niet gekozen worden. Blijft ze staan, dan geeft `+32 (0)470 00 00 00` de link `tel:+320470000000`, een ongeldig nummer, en belt de begeleider in een crisis niet door.
  2. Daarna worden alle andere tekens behalve `+` en cijfers weggelaten (spaties, `(`, `)`, `/`, `.`, `-`). Haakjes rond iets anders dan een losse `0`, en een nationaal nummer zonder `+` (bv. `(03) 123 45 67` → `tel:031234567`), houden hun cijfers.
  3. Een `+` die niet het eerste teken is, wordt weggelaten. Blijven er geen cijfers over, dan komt er geen link (gewone tekst).

  De getoonde tekst is altijd het nummer zoals ingevuld; alleen de `href` wordt omgezet. Het nummer is al gevalideerd met het patroon van §3.3, dus er kan geen ander schema in de link komen. Het besturingssysteem kiest de app die belt. binnenzak stuurt niets naar een server, maar het nummer gaat wel naar die app (zie hierboven). In bewerkvelden, de afdruk, de PDF en Word is het nummer gewone tekst (geen link-annotatie). In de presentatiemodus geen link.
- De DPIA (#191) vermeldt dat de organisatie de contactpersonen informeert dat hun nummer in het plan staat. Dat is werk van de organisatie, niet van de app.
- De DPIA (#191) vermeldt ook dat een klik op een `tel:`-link het nummer van een derde doorgeeft aan de bel-app van het toestel, die buiten binnenzak valt en het nummer in haar cloud kan loggen. De organisatie kiest met `telLinks` of dat op haar toestellen mag, en welke bel-app ze als standaard instelt.

### 5.3 Afdruk en poster (B-63)

- Standaard op elke afdruk, poster, PDF en Word-export: voornaam, data, opgesteld door, de fasen met hun lijsten, en per contactpersoon **alleen de rol en "wanneer bellen"** *(voorstel aan de PO: de PO besliste "contactgegevens alleen na een keuze"; deze spec leest "contactgegevens" als naam en telefoonnummer)*.
- Drie vinkjes in het afdrukvenster, standaard uit en nooit bewaard (ook niet in `localStorage`): **Achternaam tonen**, **Foto tonen**, **Namen en telefoonnummers van contactpersonen tonen**. Bij elke nieuwe afdruk staan ze weer uit.
- Of de dossier-PDF dezelfde standaard volgt, of standaard alles toont omdat ze in het dossier hoort (B-02), is een vraag voor de PO (§13). Tot die beslissing volgt de PDF dezelfde standaard.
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
  - **Neutrale bestandsnaam:** de voorgestelde naam is voor elke download zonder voornaam: `signaleringsplan.pdf`, `signaleringsplan.docx`, `signaleringsplan.binnenzak` en `signaleringsplan-versleuteld.binnenzak`. Dat geldt ongeacht de keuze van de PO in §13 vraag 5. Typt de gebruiker zelf een naam, dan is dat haar keuze.
  - **Waarschuwing bij elke download**, vóór het bestand gemaakt wordt, met een vaste tekst: "Dit is een gedeeld toestel. Het bestand blijft in de map Downloads staan, ook nadat je afmeldt. Bewaar het liever in de map van je organisatie en verwijder het daarna uit Downloads." Knoppen: "Toch downloaden" en "Annuleren". De keuze wordt niet onthouden. Bewaren via de connector rechtstreeks in de cloud van de organisatie (ADR-0002) is geen download en krijgt deze waarschuwing niet.
  - Komt het plan uit een versleuteld bestand, dan verschijnen de bevestiging van hierboven en deze waarschuwing samen in één venster, niet als twee vensters na elkaar.
  - Dit hoort bij #188 (gedeeld toestel). De DPIA (#191) vermeldt het restrisico: de app kan een download niet wissen, en een gebruiker die de waarschuwing wegklikt, laat een kopie achter voor de volgende gebruiker van het toestel.

## 6. Weergaven, afdruk en presentatie

### 6.1 Weergaven

| Weergave | Wat | Waar |
|---|---|---|
| **Bord** (hoofdweergave) | De fasen naast elkaar, elk in een vlak met de kleur en het patroon van de toon, een kopband met pictogram, volgnummer en naam ("1 · Groen"), en daaronder de niet-lege lijsten. Contactpersonen staan onder de fasen waarin ze horen. | Scherm vanaf 600 px, afdruk, poster, PDF. |
| **Leesversie** | Dezelfde inhoud onder elkaar: per fase een kop (`h2`) met pictogram en naam, per lijst een `h3` en een `ul`. | Schermlezers, smartphone, Word-export, afdruk als het bord niet past (§6.3). |
| **Editor** | Bewerken van kop, fasen, items en contactpersonen (#180, #181). | Alle toestellen; op smartphone voor lezen en kleine aanvullingen (B-06). |

- **Smartphone (< 600 px, vanaf 360 px):** de leesversie, met de kop van de fase als `position: sticky` bovenaan tijdens het scrollen, zodat je altijd ziet in welke fase je leest. Geen horizontale scroll.
- Het bord staat altijd op het **lichte blad** (`--sheet-bg`), ook in het donkere thema, zoals het blad van Gezinsplan (B-53). Zo zijn er maar één set fasekleuren voor scherm en papier.
- De gekozen weergave wordt **niet** in het plan bewaard (anders dan B-56 voor Gezinsplan): het bord is de standaard en de smartphone kiest zelf. *(Voorstel aan de PO.)*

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
- Het minimum van 14 pt op A3 is A4 × √2, dus een A4 die op A3 vergroot wordt, haalt het ook. Of 14 pt op een poster van op 2 tot 3 meter leesbaar is, weten we niet (§13).

### 6.4 Poster

"Als poster" = de A3-afdruk via de browser, **plus** de vector-PDF op A3 (#184). Tekst in de PDF is vectortekst, dus een drukkerij kan ze zonder verlies vergroten naar A2 of A1. De app biedt zelf **geen** A2 of A1 aan in de browser (onbetrouwbaar per printer en browser).

### 6.5 Presentatie (#183)

Het presentatiekader uit #174. Een overzichtsslide (de fasen als kleine vlakken) en daarna één slide per fase met al haar lijsten en de contactpersonen van die fase (rol en "wanneer"; naam en nummer alleen als het plan geopend is en de gebruiker het in de presentatie aanzet, niet bewaard). Past een fase niet bij het minimum van §6.3, dan wordt de slide scrollbaar; de tekst wordt niet kleiner. Bij elke slidewissel kondigt een live-regio de fase aan ("Fase 2 van 3: Oranje").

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
- Inhoud = de leesversie met de keuzes van het afdrukvenster (§5.3): titel "Signaleringsplan" en de voornaam, per fase een kop 1 met de naam en het volgnummer (de kleur is opmaak, de naam draagt de betekenis), per lijst een kop 2 en een opsomming, de contactpersonen als tabel.
- **Documenteigenschappen** (`docProps/core.xml`, `app.xml`): `dc:title` "Signaleringsplan", geen `dc:creator`, geen `cp:lastModifiedBy`, geen voornaam, geen bedrijfsnaam (ADR-0003 punt 9). Een test leest het zip-archief en controleert dat.
- Geen ingesloten lettertype, geen externe relaties (`TargetMode="External"`), geen macro's.
- De bibliotheek (schrijven van een zip of docx) wordt in #192 gemotiveerd, lazy geladen, en mag geen netwerkcode bevatten (privacy-guard).

### 8.2 Import uit Word (#193)

- Lokaal: de gebruiker kiest een `.docx`. Er gaat niets naar buiten. Een `.doc` of `.docm` wordt geweigerd.
- Het resultaat is een **voorstel**: een nieuw plan met nieuwe ID's, dat de begeleider in een overzicht nakijkt vóór het een plan wordt. Niets wordt stil overgenomen.
- Toewijzing: een kop of tabelkolom die (zonder hoofdletters) "groen", "oranje" of "rood" bevat, wordt een fase met die toon; een tussenkop die "signalen", "wat helpt", "wat niet" of "uitlokken"/"trigger" bevat, bepaalt de lijst; elk lijstpunt of elke alinea wordt een item (platte tekst, afgekapt op 300 tekens met een melding). Alles wat niet in te delen is, komt in een lijst "Niet ingedeeld" in het voorstel, die de begeleider zelf verdeelt of weggooit. Contactpersonen worden **niet** automatisch herkend *(voorstel aan de PO)*: telefoonnummers in de tekst blijven gewone tekst in "Niet ingedeeld".
- Afbeeldingen, links, opmerkingen en bijgehouden wijzigingen uit Word worden genegeerd.
- **Beveiliging:** een `.docx` is een zip-archief, dus onbetrouwbare invoer. Hoogstens **10 MB** gecomprimeerd, hoogstens **50 MB** uitgepakt in totaal en **1000** bestanden in het archief (zip-bom). Alleen `word/document.xml` (en `word/numbering.xml` voor lijsten) wordt gelezen, met `DOMParser` (`application/xml`), die geen externe entiteiten ophaalt. Geen `innerHTML` met inhoud uit het bestand. Het resultaat gaat door dezelfde validatie als een `.binnenzak`-bestand.
- Foutcodes: `docx-te-groot`, `docx-ongeldig`, `docx-leeg`. De meldingen bevatten geen inhoud of bestandsnaam.

## 9. Foutgevallen

Een fout heeft een code; de melding komt uit i18n; geen inhoud, namen, nummers of veldwaarden in melding, log of diagnoserapport (ADR-0001, B-16).

| Code | Wanneer | Gedrag | Melding (nl-BE) |
|---|---|---|---|
| `andere-app` | `app` ≠ `signaleringsplan` | Weigeren; de launcher kan het bestand naar de juiste app sturen (#179) | Dit bestand hoort bij een andere binnenzak-app. |
| `ongeldig` | Schema van §3.3 geschonden (types, te lange tekst, te veel items of fasen, 0 fasen, onbekende toon, dubbele ID, ongeldige datum, telefoon met letters, foto die geen toegelaten data-URL is) | Weigeren | Dit bestand is beschadigd of onvolledig en kon niet geopend worden. |
| `nieuwere-payload` | `schemaVersion` > 1 | Alleen-lezen openen, niets terugschrijven | Dit plan is gemaakt met een nieuwere versie van Signaleringsplan. Je kunt het bekijken en exporteren, maar niet wijzigen. |
| `te-groot`, `geen-json`, `geen-envelop`, `nieuwere-envelop`, `versleuteld`, `groot` | Zoals `bestandsformaat.md` §7 | Idem | Idem, met "Signaleringsplan" in plaats van "Gezinsplan" waar de app genoemd wordt |
| `docx-te-groot`, `docx-ongeldig`, `docx-leeg` | §8.2 | Geen voorstel | Dit Word-bestand kon niet ingelezen worden. / … is te groot. / … bevat geen tekst die we konden overnemen. |
| (geen code) | Plan past niet op één blad | Leesversie-afdruk (§6.3) | Het plan past niet op één blad. Het wordt over meerdere bladen afgedrukt. |
| (geen code) | Twee fasen met dezelfde toon | Openen, uitleg in de editor | Twee fasen hebben dezelfde kleur. Kies voor elke fase een andere kleur. |

## 10. Beveiligingsoverwegingen

1. **Elk bestand en elke import is onbetrouwbare invoer** (`bestandsformaat.md` §8). Platte tekst in de payload wordt altijd als tekst gerenderd (React-tekstknooppunten), nooit als HTML.
2. **`tel:`-links** worden alleen gebouwd uit een nummer dat het patroon van §3.3 haalt, volgens de stappen van §5.2; de `href` bevat alleen `tel:`, hoogstens één `+` vooraan, en cijfers. Standaard alleen op een touchtoestel, tenzij de organisatie met `telLinks` anders kiest (§5.2).
3. **Foto:** alleen png, jpeg of webp als data-URL, opnieuw gecodeerd via canvas bij het toevoegen (EXIF met locatie valt zo weg), verkleind tot 1600 px.
4. **Prototype-vervuiling:** een fixture met `__proto__` en `constructor` op elk niveau; samenvoegen gebruikt `Map`'s per ID, geen `Object.assign` of eigen deep-merge (`bestandsformaat.md` §8 punt 4).
5. **Kleuren:** de toon is een `enum`; een kleur komt nooit als vrije waarde uit het bestand in een stijl. Zo kan een bestand geen CSS injecteren.
6. **Word:** limieten tegen zip-bommen, geen externe entiteiten, geen macro's (§8.2).
7. **Geen eigen cryptografie:** versleuteling volgt `versleuteling.md` (WebCrypto, AES-GCM, PBKDF2).
8. **Geen netwerk:** de app doet geen verzoek bij openen, bewerken, samenvoegen, afdrukken, exporteren of importeren, behalve de connectors naar de cloud van de organisatie (ADR-0002) en het tokenverzoek van de licentie, zonder inhoud.

## 11. Testplan

### 11.1 Fixtures (#175)

In `packages/core/fixtures/signaleringsplan/`, met fictieve gegevens (geen echte namen; telefoonnummers uit een duidelijk fictieve reeks zoals `+32 470 00 00 00`).

| Map | Inhoud | Verwachting |
|---|---|---|
| `geldig/` | volledig plan (3 fasen, alle lijsten, 3 contactpersonen, beide data); minimaal plan (1 fase, leeg); lang plan (6 fasen, 20 items per lijst van 300 tekens, 20 contactpersonen); 12 fasen en 40 items (na samenvoegen); dubbele toon; lege fasenaam en lege items; verweesde `faseIds`; met foto; sjabloon; onbekende velden op elk niveau; versleuteld (PBKDF2, met markeerteksten) | Schema geldig; round-trip byte-gelijk (ook met verweesde `faseIds`: de schrijver ruimt niet op, §4.2 C3) |
| `geldig/` (sjabloon) | `sjabloon-met-persoonsgegevens`: `kind: "template"` met markeerteksten in voornaam, achternaam, foto, data, opgesteld door, contactnaam en telefoon | Schema geldig; een plan eruit heeft die velden leeg (§3.8 S2) |
| `geldig/` (sjabloon) | `sjabloon-met-onbekende-velden`: `kind: "template"`, `schemaVersion` 1, met een onbekend veld met een markeertekst op elk niveau (envelop, payload, `kop`, fase, item, contactpersoon), bv. `"notitie": "MARKEER-ONBEKEND-…"` | Schema geldig; een plan eruit bevat geen enkel onbekend veld en geen markeertekst (§3.8 S2) |
| `geldig/` (sjabloon) | `sjabloon-versleuteld-met-onbekende-velden`: dezelfde inhoud als hierboven, versleuteld met een wachtwoordzin (PBKDF2), zodat het onbekende envelopveld na het versleutelen in `extra` zit (ADR-0016) | Schema geldig; na ontsleutelen bevat een plan eruit geen `extra`, geen enkel onbekend veld en geen markeertekst (§3.5, §3.8 S2) |
| `ongeldig/` | 0 fasen; 13 fasen; 41 items; tekst van 301 tekens; onbekende toon; toon `"Rood"`; dubbele ID; `faseIds` geen UUID; datum `2026-02-30`; telefoon `javascript:alert(1)`; foto als `https://`-URL; foto SVG; besturingsteken in een naam; `__proto__`-sleutels | Schema ongeldig; lezer geeft `ongeldig` (behalve `__proto__`: geen vervuiling) |
| `toekomst/` | `schemaVersion` 2 | Alleen-lezen |
| `andere-app/` | een Gezinsplan-bestand | `andere-app` |

### 11.2 Kern (Vitest)

1. Ajv en de runtime-validatie zijn het eens over elke fixture.
2. Round-trip: lezen en schrijven zonder wijziging geeft dezelfde tekst; onbekende velden blijven (onversleuteld) of volgen ADR-0016 (versleuteld).
3. Versleuteld: geen enkele markeertekst uit voornaam, achternaam, items, fasenamen, rol, naam of telefoon staat leesbaar in het bestand (zoek op de JSON-vorm `"voornaam":"…"` én op de markeertekst zelf).
4. `migrate(1, p)` is de identiteit; `schemaVersion` 2 geeft `readOnly` en wordt niet teruggeschreven.
5. Sjabloon → plan: alle ID's nieuw, `faseIds` mee omgezet, sjabloon ongewijzigd, persoonsvelden leeg en geen onbekende velden (§3.8 S2; de privacytest staat in §11.4 punt 10).
6. Elke foutcode van §9: de melding en elk logbericht bevatten geen markeertekst uit het bestand (gespiede `console`).

### 11.3 Samenvoegen (#176)

1. De negen voorbeelden van §4.4 als tabeltest, met de verwachte uitkomst of de verwachte conflictlijst.
2. Een conflict in een fase, item of contactpersoon heeft nooit een voorselectie en valt niet onder een bulkkeuze; ook niet voor een fase met toon `rood`, en ook niet als die hernoemd is (test met A3, F3, V2, plaats).
3. Commutativiteit waar geen conflict is: `merge(basis, A, B)` en `merge(basis, B, A)` geven dezelfde inhoud (volgorde van nieuwe onderdelen aan beide kanten uitgezonderd: die van "mijn" versie eerst, zoals `mergeComments`).
4. Idempotent: `merge(basis, A, A)` = A.
5. Samenvoegen van twee versies aan de editorlimiet geeft een schema-geldig resultaat (12 fasen, 40 items).
6. Geen netwerk en geen inhoud in logs: gespiede `fetch` en `console`.
7. ID's overleven opslaan, versleutelen, ontsleutelen en samenvoegen.
8. C3: een samenvoeging waarin de andere kant fase R verwijderde (F2) en c1.faseIds = [R] had, geeft c1.faseIds = []; een gewoon bewaren van een bestand met een verweesde `faseIds` laat die ID staan (byte-gelijk).

### 11.4 Privacy

1. `document.title` bevat nooit de voornaam (test met een markeernaam).
2. Recente documenten: het ruwe record bevat exact `id, v, app, kind, key, at` en geen markeertekst (`startscherm.md` §12 test 12).
3. Diagnoserapport: geen markeertekst uit een volledig plan (naar `diagnose.privacy.test.tsx`).
4. Geschiedenisregels: alleen vaste zinnen; geen fasenaam, item, naam of nummer.
5. Afdruk: zonder vinkjes geen achternaam, foto, naam of nummer van een contactpersoon in de afdrukweergave; met vinkje wel; na sluiten staan de vinkjes weer uit en is niets bewaard (`localStorage`, IndexedDB).
6. Word-export: `docProps/core.xml` en `app.xml` bevatten geen markeertekst; geen externe relaties.
7. `tel:`-link: alleen `tel:`, een `+` vooraan en cijfers in de `href`; geen link in afdruk, PDF en Word. Tabeltest (§5.2):
   - `+32 470 00 00 00` → `tel:+32470000000`
   - `+32 (0)470 00 00 00` → `tel:+32470000000` (de `(0)` valt weg)
   - `+32 ( 0 ) 470/00.00.00` → `tel:+32470000000`
   - `0470 00 00 00` → `tel:0470000000`
   - `(03) 123 45 67` → `tel:031234567` (geen `+`, dus de haakjes vallen weg maar de cijfers blijven)
   - `+31 (0)20 000 0000` → `tel:+31200000000`
   - `00 32 (0)470 00 00 00` → `tel:00320470000000` (zonder `+` wordt `(0)` niet herkend; een bekende beperking, in de hulptekst raadt de editor `+32` aan)
   - `+` of `()` → geen link
8. **Versleutelde bestandsnaam (P1):** een plan met voornaam `Robinmarker` versleuteld exporteren, en "Bewaren als" van een plan met `encryption` ≠ `null`, stellen `signaleringsplan-versleuteld.binnenzak` voor; de voorgestelde naam bevat de markeernaam nooit. Onversleuteld bewaren stelt `Robinmarker-signaleringsplan.binnenzak` voor (zolang de PO de voornaam in de bestandsnaam behoudt, §13 vraag 5).
9. **SharePoint-metadata (P2):** met metadata aan schrijft de connector bij een versleuteld bestand geen titel (leeg, ook als er een oude waarde stond) en nooit de markeernaam; bij een onversleuteld bestand de voornaam. Test op de aanvraag die de connector naar Graph stuurt (gemockt), niet alleen op de UI.
10. **Sjablonen (S1, S2):** "Bewaren als sjabloon" van een volledig plan met markeerteksten in voornaam, achternaam, foto, opgesteld door, data, contactnaam, telefoon, `history`, `comments`, onbekende payloadvelden en een onbekend envelopveld (bv. `"reviewer": "MARKEER-ENVELOP"`): het geschreven sjabloon bevat geen enkele van die markeerteksten, en rol, `wanneer`, fasen en items blijven. Hetzelfde met een plan uit een versleuteld bestand waarvan het onbekende envelopveld in `extra` zit: het sjabloon heeft geen `extra` en, onversleuteld of versleuteld bewaard (na ontsleutelen gecontroleerd), geen markeertekst. Een plan uit de fixture `geldig/sjabloon-met-persoonsgegevens` heeft al die velden leeg, toont de melding van S2, en de melding en de logs bevatten geen markeertekst. Een plan uit de fixture `geldig/sjabloon-met-onbekende-velden`: (a) het plan in het geheugen en (b) het plan na bewaren, na Word-export en na samenvoegen met een ander plan bevatten geen enkel onbekend veld en geen markeertekst; de app toont de melding over onbekende velden; die melding, de logs en het diagnoserapport bevatten geen veldnaam en geen markeertekst; het sjabloonbestand is byte-gelijk gebleven. Dezelfde controles met de fixture `geldig/sjabloon-versleuteld-met-onbekende-velden`: na het ontsleutelen bevat het nieuwe plan geen `extra` en geen markeertekst uit `extra` of uit de payload, ook niet na bewaren (onversleuteld en versleuteld) en na samenvoegen. Een sjabloon met `schemaVersion` 2 geeft `nieuwere-payload` en er ontstaat geen plan.
11. **PDF-metadata:** een PDF en een dossier-PDF van een plan met voornaam `Robinmarker`, achternaam `Peetersmarker` en een contactpersoon met naam en telefoon als markeertekst, met **alle** vinkjes van het afdrukvenster aan: het info-woordenboek heeft `/Title` exact "Signaleringsplan"; `/Subject`, `/Keywords` en `/Author` ontbreken of bevatten geen markeertekst, en ook de XMP-metadata (als die er is) bevat er geen. Test op de bytes van de PDF, niet op de invoer van de generator.
12. **Klare kopie van een plan uit een versleuteld bestand (§5.4):** open een versleuteld plan, herlaad de app (en apart: open een nieuw tabblad), en probeer elke uitvoer van de lijst in §5.4 (afdruk, PDF, dossier-PDF, Word, onversleuteld "Bewaren als", "Kopie voor iemand buiten het team"): elke uitvoer vraagt de bevestiging, en "Annuleren" maakt geen bestand en geen afdruk. Na een opmerking plaatsen blijft dat zo. Met een meta die niet te lezen is (gemockte fout) vraagt de app de bevestiging ook (fail-closed). Een gewoon onversleuteld plan vraagt geen bevestiging.
13. **Modus `shared` en downloads (§5.4):** in de modus `shared` stelt elke download (PDF, Word, `.binnenzak` onversleuteld en versleuteld) een naam voor zonder de markeernaam `Robinmarker`, en toont eerst de waarschuwing over de map Downloads; "Annuleren" maakt geen bestand. Bij een plan uit een versleuteld bestand verschijnt één venster met beide teksten. In de modus `personal` verschijnt de waarschuwing niet.
14. **`tel:`-link per toestel (§5.2):** met een gemockte `matchMedia` geeft alleen "coarse en geen fine pointer" een link; met een muis is het gewone tekst. `telLinks: "altijd"` geeft altijd een link, `"nooit"` nooit, en een ontbrekende of onbekende waarde gedraagt zich als `"touch"`.

### 11.5 Afdruk, presentatie en toegankelijkheid (#182, #183, #189)

1. Met het lange plan op A4 en A3, liggend en staand: geen tekst kleiner dan het minimum van §6.3, niets afgekapt, geen fasekop alleen onderaan een pagina.
2. Elke fase heeft in de afdruk een naam, een volgnummer, een pictogram en een patroonklasse, los van de kleur.
3. `tokens.test.ts`: de contrastwaarden van §7.2 halen hun drempel.
4. Presentatie: geen tekst onder 22 CSS-px; live-regio kondigt de fase aan.
5. axe zonder schendingen op bord, leesversie en editor; geen horizontale scroll op 360 px.

## 12. ADR's

- Deze spec **past geen aanvaarde ADR aan** en wijkt er niet van af. Ze vult ADR-0003 in voor een nieuwe `app` (wat punt 2 voorziet), volgt ADR-0012 en ADR-0016 voor de versleuteling, ADR-0006 en #23 voor het samenvoegen, ADR-0015 en B-30 voor de recente documenten, en ADR-0003 punt 9 en B-22 voor de SharePoint-metadata (alleen app, titel en laatst gewijzigd).
- **Te controleren door de reviewer:** S1 (§3.8) laat onbekende velden (payload en envelop, ook `extra` van ADR-0016) weg bij "Bewaren als sjabloon", en S2 laat onbekende velden (payload en envelop, ook `extra`) weg bij het maken van een plan uit een sjabloon. Deze spec leest ADR-0003 punt 5 ("onbekende velden blijven behouden bij opslaan") als een regel voor het bewaren van hetzelfde document, niet voor het maken van een nieuw, afgeleid document met een nieuwe `id`. Vindt de reviewer of de PO dat een afwijking, dan komt er een nieuwe ADR met status "Voorgesteld", en worden S1 en S2 tot dan "weigeren als er onbekende velden zijn" (bij S2: geen plan maken uit dat sjabloon, met de melding van S2). Behouden is in geen geval de terugvaloptie, want dan verspreidt een onzichtbaar veld zich over alle plannen uit het sjabloon.
- S2 wijkt af van `bestandsformaat.md` §2.4 (een spec, geen ADR), en alleen voor `app: "signaleringsplan"`. Voor Gezinsplan blijft §2.4 ongewijzigd; dat de Gezinsplan-lezer onbekende velden uit een sjabloon wel meeneemt, valt buiten dit issue.
- De regels voor downloads in de modus `shared` (§5.4: neutrale bestandsnaam en waarschuwing) vullen ADR-0007 punt 3 aan voor wat de app niet kan wissen. Ze maken niets losser en zijn dus geen afwijking.
- P1 en P2 (§5.1) maken de privacyregels strenger dan ADR-0003 punt 9 en B-22 toelaten (minder metadata bij een versleuteld bestand), in lijn met ADR-0012. Dat is geen afwijking.
- Wat **wel** een nieuwe ADR zou vragen, en daarom hier niet gebeurt: een extra SharePoint-metadatakolom zoals "volgende evaluatie" (ADR-0003 punt 9 noemt de kolommen), een overzicht van plannen over cliënten heen op een server (ADR-0001), of een invoegtoepassing voor Word (#194).

## 13. Open vragen en wat we niet weten

Vragen voor de PO (komen ook in de PR):

1. **Strikte samenvoegregel voor elke fase** (§4.3): geldt "nooit automatisch" voor alle fasen en de contactpersonen, of alleen voor fasen met toon `rood`? Voorstel: alle fasen, want "rood" is met vrije fasen niet betrouwbaar te herkennen.
2. **Platte tekst in items** (§2.3), geen vet of opmaak. Dat wijkt af van de tekst van #180.
3. **Contactgegevens op de afdruk** (§5.3): rol en "wanneer bellen" standaard wel, naam en nummer pas na een keuze. Klopt die lezing van B-63?
4. **Dossier-PDF** (§5.3): dezelfde standaard als de poster, of standaard volledig (achternaam en contactgegevens wel, foto niet)?
5. **Bestandsnaam** (§5.1): voornaam in de voorgestelde bestandsnaam van een onversleuteld bestand, zoals Gezinsplan, of nooit een naam? (Een versleuteld bestand krijgt sowieso een neutrale naam, P1.)
6. **Weergavekeuze niet in het plan** (§6.1), anders dan B-56.
7. **Word-import zonder contactpersonen** (§8.2).
8. **"Welke cliënten hebben nog geen plan?"** Kan niet zonder server (ADR-0001). Een opt-in kolom "volgende evaluatie" in SharePoint zou een overzicht in SharePoint zelf mogelijk maken, maar vraagt een nieuwe ADR (§12). Wil de PO dat later onderzoeken?
9. **Status "besproken met de cliënt"** (datum en met wie): niet in v1. Gewenst in een volgende `schemaVersion`?
10. **Pictogrammen of foto's per signaal** (voor cliënten die niet lezen): niet in v1; zou de grootte en de afdruk sterk veranderen.
11. **SharePoint-metadata bij een versleuteld bestand** (§5.1 P2): de titel blijft al leeg. Moet de app dan ook de kolom "app" leeg laten (of helemaal geen metadata schrijven), zodat de zoekindex niet toont welke bestanden signaleringsplannen zijn? Voorstel: "app" mag, want het staat toch leesbaar in het bestand.
12. **Onbekende velden in een sjabloon** (§3.8 S1 en S2, §12): weglaten bij "Bewaren als sjabloon" en bij het maken van een plan uit een sjabloon (voorstel), of in beide gevallen weigeren zolang er onbekende velden zijn? Behouden is geen optie (§12).
13. **`tel:`-links** (§5.2): standaard alleen klikbaar op een touchtoestel, met een instelling `telLinks` voor de organisatie (voorstel), of overal klikbaar, of nooit? Op een desktop geeft een klik het nummer van een derde door aan Teams, Skype of een softphone.

Wat we niet weten:

- **Leesbaarheid op afstand.** De minima van §6.3 (10 pt op A4, 14 pt op A3) zijn gebaseerd op gangbare richtlijnen voor gedrukte tekst, niet op een meting in een leefgroep. Of 300 tekens per item en 20 items per lijst een poster nog leesbaar houden, moet de pilot tonen. Een kortere limiet (bv. 150 tekens) is een mogelijke bijsturing; dat kan binnen versie 1 alleen in de editor, niet in het schema.
- **Het design.** Er is nog geen ontwerp voor het bord. Kleurwaarden en patronen zijn een voorstel dat de contrastdrempels haalt; het design kan ze vervangen zolang §7.2 gehaald wordt.
- **Het samenvoegscherm van #23** bestaat nog niet, en ook niet hoe het de basis bewaart. Deze spec levert regels, geen scherm. Ontbreekt in #23 iets (bv. "geen voorselectie" of "geen bulkkeuze" per soort conflict), dan zet #176 dat als comment op #23.
- **Merknamen.** "Signaleringsplan" is beslist (B-59). De standaardnamen van de fasen (Groen, Oranje, Rood) en de lijstkoppen zijn algemene termen; een juridische controle is niet gebeurd (Q-04).
- **Namen in vrije tekst van een sjabloon.** S1 en S2 (§3.8) wissen de velden die voor namen en nummers bedoeld zijn, maar niet een naam die iemand in een item, een fasenaam of `wanneer` typte ("Bel mama Els"). Dat kan de app niet betrouwbaar herkennen; de bevestiging bij "Bewaren als sjabloon" wijst erop. Restrisico voor de DPIA (#191).
- **Touchdetectie.** `pointer: coarse` en `any-pointer: fine` (§5.2) zeggen iets over het invoertoestel, niet over welke app `tel:` afhandelt. Een tablet met een softphone als standaard krijgt dus toch een link. Of dat in de praktijk voorkomt, weten we niet; de instelling `telLinks: "nooit"` dekt het af.
- **Word-bibliotheek.** Welke bibliotheek #192 en #193 gebruiken, en of één bibliotheek beide kan, is niet onderzocht.

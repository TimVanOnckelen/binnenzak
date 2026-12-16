# Spec: startscherm en recente documenten

- **Status:** Goedgekeurd door de PO op 2026-12-15 (comment "Ziet er goed uit" op PR [#114](https://github.com/TimVanOnckelen/binnenzak/pull/114)), bij [#103](https://github.com/TimVanOnckelen/binnenzak/issues/103).
- **Gebruikt door:** de start-UI van Gezinsplan ([#104](https://github.com/TimVanOnckelen/binnenzak/issues/104)) en later de launcher ([#106](https://github.com/TimVanOnckelen/binnenzak/issues/106)).
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0004](../adr/0004-versleuteling-toestelsleutel-en-passkey.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md); B-01, B-06, B-07, B-10, B-22; architectuur §5.4. Aanvaard op 2026-12-15: **B-30** in [`beslissingen.md`](beslissingen.md) en **[ADR-0015](../adr/0015-bestandshandles-recente-documenten.md)** (geen bestandshandles in v1, §7.3). Bij twijfel wint een aanvaarde ADR.

## 0. Samenvatting

- Het startscherm verschijnt als er geen plan open is. Het biedt "Nieuw plan", "Plan openen (bestand)", "Verder met je laatste plan" (alleen als dat kan), "Voorbeeld bekijken" en later sjablonen van de organisatie.
- Een **recente verwijzing** is een klein record in IndexedDB `binnenzak-recent`, met alleen: een id, de app, de soort verwijzing, een sleutel (een UUID) en een tijdstip. **Geen titel, geen bestandsnaam, geen inhoud.** De titel die het startscherm toont, leest de app uit het document zelf, op het moment van tonen.
- Daardoor bevat de lijst geen inhoud en geen namen, alleen een beperkt gebruiksgegeven (het tijdstip, §4.2), en wordt ze niet apart versleuteld. Die uitzondering op ADR-0004 staat ook in `versleuteling.md` §1.2, §3.5 en §12 (§5.2).
- In de modus `shared` opent de module IndexedDB niet eens. De lijst is altijd leeg en de knop "Verder met je laatste plan" bestaat niet.
- **Geen netwerkverkeer, geen nieuwe dependency, niets naar onze servers** (§9).
- Bestandshandles (File System Access API) bewaren we in v1 **niet**: een handle bevat een leesbare bestandsnaam en kan niet versleuteld worden, wat botst met ADR-0004. ADR-0015 (aanvaard) legt dat vast; later kan alleen een nieuwe ADR dat veranderen (§7.3).

## 1. Wanneer het startscherm verschijnt

### 1.1 Bij de start van de app

Het startscherm verschijnt als **alle** volgende voorwaarden gelden, nadat de opslag geladen is (`StoreStatus` = `ready`):

1. Er is geen huidig document (geen meta `current`, of `current` wijst naar een document dat niet bestaat).
2. Er werd niets hersteld: er is geen melding over een kopie (`melding.recovered`, `melding.recoveredOld`) die de gebruiker eerst moet zien.
3. De app werd niet geopend met een bestand (PWA `file_handlers` of `launchQueue`). Dan opent dat bestand meteen.
4. Er is geen URL-parameter die iets anders vraagt (bv. het voorbeeld, #104).

In alle andere gevallen opent de app zoals vandaag het huidige plan. **Een bestaand plan op dit toestel opent dus nog altijd meteen**; het startscherm vervangt alleen het lege plan dat een nieuwe gebruiker nu ziet.

In de modus `shared` is er bij de start nooit een huidig document (alles is gewist, #13), dus verschijnt het startscherm altijd, ook na "Nieuwe sessie starten".

### 1.2 Later opnieuw bereiken

- Menu **Bestand > Start** (`start.menu`). Het startscherm opent als een volledig scherm boven het plan, met bovenaan de knop **"Terug naar je plan"** (`start.terug`) zolang er een plan open is. `Escape` doet hetzelfde.
- Het open plan blijft ondertussen ongewijzigd in het geheugen en (in `personal`) in IndexedDB. Naar Start gaan bewaart of wist niets.
- "Nieuw plan" en "Plan openen" vanaf het startscherm volgen dezelfde bevestigingen als vandaag in het menu (een plan dat nog niet als bestand bewaard is, enz.). Het startscherm voegt geen nieuwe paden toe om een plan te vervangen.

### 1.3 Toegankelijkheid (B-09)

- Het startscherm is een `main` met een `h1` ("Waar wil je mee beginnen?"). De keuzes zijn echte `button`-elementen in de tabvolgorde, in de volgorde van §2.
- Bij het openen gaat de focus naar de `h1` (met `tabIndex=-1`); bij "Terug naar je plan" naar het element dat het startscherm opende.
- De drie regels (§3) zijn gewone tekst in een lijst, geen tooltip.

## 2. De keuzes

In deze volgorde, als knoppen van gelijke grootte. De primaire knop is "Verder met je laatste plan" als die er is, anders "Nieuw plan".

| Keuze | i18n-sleutel | Wanneer zichtbaar | Wat ze doet |
|---|---|---|---|
| Verder met je laatste plan | `start.verder` | Alleen als §5.4 een bruikbare verwijzing geeft, en nooit in `shared` | Opent het document uit de verwijzing (§7) |
| Nieuw plan | `start.nieuw` | Altijd | Zoals Bestand > Nieuw plan vandaag |
| Plan openen (bestand) | `start.openen` | Altijd | Zoals Bestand > Openen vandaag: de bestandskiezer (Chromium) of `<input type=file>` (WebKit). Ook `.gpl` |
| Voorbeeld bekijken | `start.voorbeeld` | Altijd | Opent het voorbeeldplan, uitgewerkt in #104 |
| Sjablonen van je organisatie | `start.sjablonen` | Alleen als de organisatie sjablonen instelde (#27) | Uitgewerkt in #27. In v1 is er alleen een plaats in de lay-out; de knop is er niet zolang #27 niet klaar is |

Onder "Verder met je laatste plan" staat één regel met wat de gebruiker terugvindt (`start.verderDetail`):

- de titel van het plan, **gelezen uit het document** op het moment dat het startscherm verschijnt (§4.3), en
- het tijdstip `at` van de verwijzing, in `nl-BE` (`Intl.DateTimeFormat('nl-BE', { dateStyle: 'long', timeStyle: 'short' })`).

Heeft het plan geen titel, of kan de app het document niet lezen zonder iets te ontgrendelen (passkey, #12), dan toont ze alleen het tijdstip (`start.verderDetailZonderTitel`).

De titel komt **nooit** in een `title`-attribuut, een `aria-describedby` naar een verborgen element buiten het scherm, het documenttitel-element van de browser (`document.title`) of een log. Alleen zichtbare tekst in de knop.

## 3. De drie regels over waar je plan staat

Onder de keuzes staan altijd drie korte regels. Welke set de app toont, hangt af van de modus.

| Modus | Wanneer | Sleutelvoorvoegsel |
|---|---|---|
| Gratis lokaal | `personal`, geen cloudconnector actief (ook met een organisatielicentie zolang #21 er niet is) | `start.regels.lokaal` |
| Organisatie met cloud | `personal`, en een cloudconnector van de organisatie is actief (#21–#23) | `start.regels.cloud` |
| Gedeeld toestel | `shared` (ADR-0007) | `start.regels.gedeeld` |

Waarom "organisatie met cloud" pas met een actieve connector: zonder #21 staat het plan ook bij een organisatie gewoon op het toestel. Een tekst die "in de cloud" zegt, zou dan niet kloppen.

### 3.1 Teksten (nl-BE)

Kop boven de regels: `start.regels.titel` = "Waar staat je plan?"

**Gratis lokaal**

| Sleutel | Tekst |
|---|---|
| `start.regels.lokaal.1` | Je plan staat alleen op dit toestel, in deze browser. |
| `start.regels.lokaal.2` | Niets gaat naar binnenzak: wij kunnen je plan niet zien. |
| `start.regels.lokaal.3` | Wis je de gegevens van deze browser, dan is je plan weg. Bewaar het daarom ook als bestand. |

**Organisatie met cloud**

| Sleutel | Tekst |
|---|---|
| `start.regels.cloud.1` | Je plan staat in de cloud van je organisatie, of op dit toestel als je dat zo kiest. |
| `start.regels.cloud.2` | Niets gaat naar binnenzak: wij kunnen je plan niet zien. |
| `start.regels.cloud.3` | Wie erbij kan, regelt je organisatie, net als bij je andere documenten. |

**Gedeeld toestel**

| Sleutel | Tekst |
|---|---|
| `start.regels.gedeeld.1` | Dit is een gedeeld toestel: je plan blijft alleen in dit tabblad. |
| `start.regels.gedeeld.2` | Niets gaat naar binnenzak: wij kunnen je plan niet zien. |
| `start.regels.gedeeld.3` | Alles wordt gewist als je afmeldt, na {duur} zonder activiteit of als je het tabblad sluit. Bewaar je plan als bestand als je het later nog nodig hebt. |

`{duur}` gebruikt de bestaande meervoudsvormen `melding.minuten_one` en `melding.minuten_other`, zoals `melding.sharedExplain`.

### 3.2 Overige teksten

| Sleutel | Tekst |
|---|---|
| `start.menu` | Start |
| `start.titel` | Waar wil je mee beginnen? |
| `start.terug` | Terug naar je plan |
| `start.verder` | Verder met je laatste plan |
| `start.verderDetail` | {titel}, laatst geopend op {tijdstip} |
| `start.verderDetailZonderTitel` | Laatst geopend op {tijdstip} |
| `start.nieuw` | Nieuw plan |
| `start.openen` | Plan openen (bestand) |
| `start.voorbeeld` | Voorbeeld bekijken |
| `start.sjablonen` | Sjablonen van je organisatie |
| `start.verderMislukt` | Je laatste plan staat niet meer op dit toestel. Begin een nieuw plan of open een bestand. |
| `start.lijstWissen` | Lijst met recente plannen wissen |

De i18n-lint van #83 controleert dat elke sleutel bestaat. De teksten volgen B-07 (Vlaams, "je", geen Engelse termen).

## 4. Het schema van een recente verwijzing

### 4.1 Wat bewaard wordt

```ts
/** Record in IndexedDB `binnenzak-recent`, object store `refs`, versie 1. */
interface StoredRecentRef {
  /** `${app}:${kind}:${key}`. Uniek, en daardoor ook de regel tegen dubbels (§4.4). */
  id: string
  /** Schemaversie van dit record. Een lezer slaat records met een andere `v` over. */
  v: 1
  /** De app die het document opent. `^[a-z][a-z0-9-]{0,31}$`, bv. `gezinsplan`. */
  app: string
  /** De soort verwijzing. In v1 alleen `indexeddb`. */
  kind: 'indexeddb'
  /** Bij `indexeddb`: het document-id in `binnenzak-<app>` (een UUID uit de envelop). */
  key: string
  /** Laatst geopend of aangemaakt, ISO 8601 in UTC (`Date.prototype.toISOString`). */
  at: string
}
```

Gereserveerde waarden voor `kind`, **niet** in v1:

| `kind` | `key` | Wanneer |
|---|---|---|
| `file` | Een `FileSystemFileHandle` (structured clone) | Niet zolang ADR-0015 geldt; alleen als een nieuwe ADR die vervangt (§7.3) |
| `connector` | `<connectorId>:<itemId>` (bv. het `driveItem.id` van OneDrive) | Bij #21–#23. Een item-id is een ondoorzichtige code, geen naam. Een pad of bestandsnaam komt er nooit in |

### 4.2 Persoonsgegevens per veld

| Veld | Kan persoonsgegevens bevatten? | Hoe beperkt |
|---|---|---|
| `id` | Nee | Samengesteld uit `app`, `kind` en `key`, die zelf geen persoonsgegevens bevatten |
| `v` | Nee | Vast getal |
| `app` | Nee | Allowlist-patroon; de module weigert iets anders |
| `kind` | Nee | Vaste waarde |
| `key` | Nee, bij `indexeddb` | Moet een UUID zijn (`/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`); de module weigert iets anders, zodat er geen naam als sleutel kan binnensluipen |
| `at` | **Beperkt**: het zegt wanneer iemand op dit toestel met een plan werkte (gebruiksgegeven) | Alleen bijgewerkt bij openen of aanmaken, niet bij elke autosave (§4.4); alleen lokaal; verdwijnt met wissen (§8). Hetzelfde soort gegeven staat al onversleuteld als `updatedAt` in de documentopslag (versleuteling §1.2 punt 7) |
| (titel) | **Ja**, een titel kan de naam van een kind of gezin zijn (B-22) | **Wordt niet bewaard.** Zie §4.3 |
| (bestandsnaam) | **Ja**, om dezelfde reden | **Wordt niet bewaard.** Ook niet via een bestandshandle (§7.3) |

### 4.3 Wat expliciet niet bewaard wordt, en waarom geen titel

Niet in een verwijzing: de titel, de bestandsnaam of het pad, inhoud van het plan (gezinsleden, secties, opmerkingen, geschiedenis), afbeeldingen of thumbnails, namen of e-mailadressen van auteurs, de grootte van het document, een etag.

**Waarom geen titel:** het issue noemde "titel" als veld. Een titel is vaak de naam van een kind (B-22). Zou de lijst hem bewaren, dan:
- staat dezelfde naam twee keer op het toestel, één keer buiten het document;
- moet de lijst met de toestelsleutel versleuteld worden (ADR-0004: de toestelsleutel versleutelt alle lokale opslag), wat de module afhankelijk maakt van #12 en van een ontgrendelde sleutel;
- kan de launcher op dezelfde origin titels van een andere app lezen.

Bij `kind: 'indexeddb'` staat het document toch al op dit toestel. Het startscherm leest de titel daarom uit het document zelf (via de opslag van de app, na #12 dus versleuteld en ontsleuteld zoals elk ander record). Zo is er één bron, en geen kopie om te beschermen of te wissen.

Een later `kind` waarbij de titel niet lokaal leesbaar is (`connector`), vraagt een aanpassing van deze spec: dan moet de titel ofwel bij het tonen opgehaald worden bij de cloud van de organisatie, ofwel versleuteld bewaard worden met de toestelsleutel (`encryptRecord` uit #12, AAD `binnenzak/v1/record/<app>/recent/<id>`).

### 4.4 Regels

- **Maximaal aantal:** `RECENT_MAX_PER_APP = 10` verwijzingen per app. Bij het toevoegen van een elfde verdwijnt de oudste (kleinste `at`, bij gelijke `at` de kleinste `id`), in dezelfde transactie.
- **Dubbels:** dezelfde `app`, `kind` en `key` geven hetzelfde `id`. Toevoegen van een bestaande verwijzing werkt alleen `at` bij (`put`); er komt geen tweede record.
- **Volgorde:** `list()` geeft de verwijzingen van de eigen app, nieuwste eerst.
- **Wanneer toevoegen** (#104): na het openen van een plan (bestand, herstel, "Verder"), na het aanmaken van een nieuw plan bij de eerste geslaagde bewaring in IndexedDB, en na het importeren. **Niet** bij elke autosave: dat zou elke 600 ms schrijven en het tijdstip zou meer over het gebruik verraden dan nodig.
- **Verwijderen per item:** `remove(id)`. Een verwijzing die al weg is, is geen fout.
- **Alles wissen:** `clear()` wist alle verwijzingen van de eigen app (via de index `app`). De launcher (#106) kan later alle apps wissen; dat valt buiten #103.
- **Ongeldige records** (geen object, onbekende `v`, een veld te veel of te weinig, een `key` die geen UUID is) slaat `list()` over zonder fout. Ze blijven staan tot `clear()` of wissen; `list()` schrijft niet.

## 5. Bewaarplaats

### 5.1 Database

- IndexedDB-database **`binnenzak-recent`** (`RECENT_DATABASE`), versie 1, op de origin van de app (`app.binnenzak.be`, architectuur §5.4).
- Eén object store `refs` met `keyPath: 'id'` en een index `app` (`keyPath: 'app'`, niet uniek).
- Waarom een eigen database en niet in `binnenzak-<app>`: de launcher (#106) moet de lijst kunnen lezen zonder de database van elke app te openen, en de opslag-connector van #11 blijft generiek. Waarom dat mag ondanks "elke app een eigen namespace" (§5.4): in deze database staat niets van de inhoud van een app, alleen sleutels en tijdstippen. De inhoud zelf blijft per app gescheiden.
- Elke module-instantie hoort bij één app (`createRecentStore({ app })`) en leest of schrijft alleen records van die app.

### 5.2 Versleuteling (ADR-0004)

De lijst wordt **niet** apart versleuteld: ze bevat geen inhoud en geen namen, en het enige gebruiksgegeven is het tijdstip `at` (§4.2). Dat is een uitzondering op "de toestelsleutel versleutelt alle lokale opslag" (ADR-0004). Ze staat, met de velden en de reden, in [`versleuteling.md`](versleuteling.md) §1.2 punt 8, §3.5 en §12 (DPIA, #32), zodat wie de versleutelingsspec leest ze niet mist.

**Restrisico:** wie een kopie van het browserprofiel heeft (back-up, gestolen schijf), leest per app tot 10 document-UUID's met het tijdstip waarop ze laatst geopend of aangemaakt werden. Dat verraadt wanneer op dit toestel met welk plan gewerkt werd, niet wat erin staat of over wie het gaat. De DPO beoordeelt dat in de DPIA.

**Zolang #12 niet op `main` staat:** niets verandert. Er is geen titel om te versleutelen. De documenten zelf staan tot #12 onversleuteld in `binnenzak-<app>`, zoals vandaag.

**Na #12:** de module verandert niet. Het startscherm leest de titel via de versleutelde opslag. In laag 2 (passkey, toestand `vergrendeld`) toont het startscherm "Verder met je laatste plan" zonder titel; de titel verschijnt pas na het ontgrendelen.

Een nieuw veld met persoonsgegevens in `StoredRecentRef` vraagt een aanpassing van deze spec **en** versleuteling met de toestelsleutel.

### 5.3 Module in `@binnenzak/core`

```ts
export const RECENT_DATABASE = 'binnenzak-recent'
export const RECENT_MAX_PER_APP = 10

export type RecentKind = 'indexeddb'

export interface RecentRef {
  id: string
  app: string
  kind: RecentKind
  key: string
  at: string
}

export interface RecentInput {
  kind: RecentKind
  key: string
}

export type RecentErrorCode = 'ongeldige-invoer' | 'niet-ondersteund' | 'opslag-mislukt'

export class RecentError extends Error {
  readonly code: RecentErrorCode
}

export interface RecentStoreOptions {
  app: string
  /** Per oproep gelezen: wordt de modus `shared` tijdens de sessie, dan stopt de module meteen. */
  mode: () => DeviceMode
  /** Injecteerbaar voor tests. `null`: deze browser heeft geen IndexedDB. */
  indexedDB?: IDBFactory | null
  now?: () => Date
  /** Alleen een vaste bewerking en een foutnaam uit de allowlist (`safeErrorName`). */
  log?: (op: 'add' | 'list' | 'remove' | 'clear' | 'open', errorName: string) => void
}

export interface RecentStore {
  add(input: RecentInput): Promise<void>
  list(): Promise<RecentRef[]>
  remove(id: string): Promise<void>
  clear(): Promise<void>
  close(): void
}

export function createRecentStore(opts: RecentStoreOptions): RecentStore
```

- `createRecentStore` gooit `RecentError('ongeldige-invoer')` bij een `app` die niet aan het patroon voldoet. Het opent nog niets.
- De verbinding opent pas bij de eerste oproep in de modus `personal`, en sluit zichzelf bij `versionchange` (zoals de IndexedDB-connector), zodat `wipeOrigin` niet geblokkeerd wordt.
- `add` bewaart **alleen** de velden van §4.1, opgebouwd uit gevalideerde invoer. Extra velden in de invoer (bv. een `title` via een cast) worden genegeerd, nooit bewaard.
- Geen `fetch`, geen `XMLHttpRequest`, geen `sendBeacon`, geen `WebSocket`, geen `console.log` met argumenten buiten `log`. Geen nieuwe dependency.
- `wipeOrigin` hoeft niet te veranderen: het wist alles wat `indexedDB.databases()` geeft. De app zet `RECENT_DATABASE` wel in haar `knownDatabases`, voor browsers zonder `databases()`. Sinds de review van #172 is dat `ORIGIN_DATABASES` uit `@binnenzak/core`: de databases van elke app op de origin, ook die van de shell.

### 5.4 Wanneer een verwijzing "bruikbaar" is (voor de knop "Verder")

1. De modus is `personal`.
2. `list()` geeft minstens één verwijzing. De app neemt de eerste.
3. Het document met id `key` bestaat in `binnenzak-<app>` (de app vraagt het op via haar eigen opslag, `LocalStore.open`). Bestaat het niet (`NotFoundError`), dan verwijdert de app de verwijzing (`remove`) en kijkt ze naar de volgende, met hoogstens `RECENT_MAX_PER_APP` pogingen.

Vindt de app niets bruikbaars, dan is de knop er niet. In Gezinsplan is er vandaag één document in IndexedDB (`current`); in de praktijk is de eerste verwijzing dus dat document, of geen.

## 6. Gedeeld toestel

- In de modus `shared` roept de module **nooit** `indexedDB.open` op: ook niet om te lezen, want openen maakt de database al aan. `list()` geeft `[]`, `add`, `remove` en `clear` doen niets en slagen.
- De knop "Verder met je laatste plan" bestaat niet (niet verborgen, niet uitgeschakeld: niet in de DOM).
- De regels zijn die van `start.regels.gedeeld` (§3.1). Geen tekst op het startscherm verwijst naar "je laatste plan" of "recente plannen".
- Wordt de modus `shared` tijdens een sessie (licentietoken, `resolveDevicePolicy`), dan wist de app alles met `wipeOrigin` (#13). Omdat `mode` per oproep gelezen wordt, schrijft de module vanaf dat moment ook niets meer, zelfs als een `add` al onderweg was vóór de transactie begon.
- Er staat geen restant van `binnenzak-recent` meer na de start in `shared`: `wipeOrigin` bij de start wist het, en de module maakt het niet opnieuw aan.

## 7. Per browser (B-06)

### 7.1 Chromium (Chrome, Edge)

- **Verder met je laatste plan:** opent de kopie in IndexedDB (`kind: 'indexeddb'`). Er is geen toestemmingsvraag: IndexedDB hoort bij de origin.
- **Een plan dat uit een bestand kwam:** de app werkt, zoals nu, op een kopie in IndexedDB. De koppeling met het bestand (terugschrijven met "Bewaren als bestand") leeft alleen in het geheugen van het tabblad (`file.ts`, #11). Na herladen of "Verder" is die koppeling weg: "Bewaren als bestand" vraagt dan opnieuw een plaats, met de bestandskiezer. Dat is vandaag al zo.
- **Geen bewaarde bestandshandle in v1** (§7.3).

### 7.2 Safari en WebKit (macOS, iPadOS, iOS)

- De File System Access API voor bestanden van de gebruiker (`showOpenFilePicker`, `showSaveFilePicker`) ontbreekt. Openen gebeurt met `<input type=file>`, bewaren met een download (#11).
- **Verder met je laatste plan:** precies zoals in Chromium, met de kopie in IndexedDB.
- **Eigen aandachtspunt:** Safari kan de opslag van een site wissen die het een tijd niet gebruikte (Intelligent Tracking Prevention, standaard na 7 dagen zonder interactie; niet voor een PWA op het beginscherm). Dan zijn het plan **en** de verwijzing weg, samen. De app toont dan geen "Verder" (§5.4 vindt het document niet, of de lijst is leeg). De back-upherinnering (B-03, #17) blijft daarom nodig. **Ik weet niet zeker** of de huidige versies van Safari dat nog precies zo doen; na te gaan in de manuele testmatrix.
- Er is in WebKit nooit een `kind: 'file'`, ook niet als een latere ADR bestandshandles in Chromium toelaat.

### 7.3 Bestandshandles bewaren: niet in v1 (ADR-0015, aanvaard)

Het issue vroeg om in Chromium een bestandshandle te bewaren en bij "Verder" de toestemming opnieuw te vragen. Dat botst met een aanvaarde ADR:

- Een `FileSystemFileHandle` kan alleen als structured clone in IndexedDB. Hij kan niet met AES-GCM versleuteld worden (hij is niet te serialiseren naar bytes).
- In die opslag staat de **bestandsnaam leesbaar** (`handle.name`), en die is vaak de naam van een kind of gezin (B-22).
- ADR-0004 zegt dat de toestelsleutel **alle** lokale opslag versleutelt, en `versleuteling.md` §3.5 dat een naam met inhoud een aanpassing van die spec vraagt.

Daarom bewaart v1 geen handles: **[ADR-0015](../adr/0015-bestandshandles-recente-documenten.md)** is op 2026-12-15 door de PO aanvaard. De module weigert elke `kind` behalve `indexeddb`.

Alleen ter informatie, voor het geval een latere ADR ADR-0015 vervangt (alternatief A of B daar), zou in Chromium gelden:

1. Bij het openen of bewaren via de bestandskiezer: een verwijzing `kind: 'file'` met de handle als `key`. Dubbels via `handle.isSameEntry()` (asynchroon, dus vóór de transactie).
2. Bij "Verder": `queryPermission({ mode: 'readwrite' })`; is dat `prompt`, dan `requestPermission` (vraagt een gebruikersgebaar: de klik op "Verder" zelf).
3. Toestemming geweigerd: de app opent de kopie in IndexedDB als die er is, en zegt dat terugschrijven naar het bestand een nieuwe keuze vraagt. De verwijzing blijft.
4. Bestand weg of verplaatst (`NotFoundError` bij `getFile()`): de verwijzing wordt verwijderd, met de melding `start.verderMislukt`.

Dit alles is buiten scope van v1.

### 7.4 Firefox

Niet in B-06, maar gedraagt zich zoals WebKit (geen File System Access API). In een privévenster kan IndexedDB ontbreken: dan geeft `list()` een `RecentError('niet-ondersteund')`, behandelt het startscherm dat als een lege lijst, en is er geen "Verder".

## 8. Voor IT en de DPO

> Deze paragraaf mag letterlijk in de IT-handleiding (#26) en de DPIA (#32).

**Welke gegevens.** Om "Verder met je laatste plan" te kunnen aanbieden, onthoudt binnenzak per app hoogstens 10 verwijzingen naar documenten die op het toestel staan. Een verwijzing bevat alleen: de naam van de app (bv. `gezinsplan`), de soort verwijzing, een willekeurige code die het document op het toestel aanwijst, en het tijdstip waarop het document laatst geopend werd. Ze bevat **geen titel, geen bestandsnaam, geen namen en geen inhoud**. De lijst is **niet versleuteld**: wie een kopie van het browserprofiel heeft, kan zien wanneer op dit toestel met welk document gewerkt werd, maar niet wat erin staat (zie ook `versleuteling.md` §12).

**Waar.** In de browser, in de IndexedDB-database `binnenzak-recent` van de origin van binnenzak. Niet op een server: er komt geen netwerkverkeer bij, en binnenzak ontvangt deze gegevens nooit (ADR-0001).

**Hoe lang.** Tot de gebruiker de lijst wist, het document vervangt (dan verdwijnt de verwijzing bij de volgende start), de gegevens van het toestel wist, of de browser de opslag van de site wist. Op een **gedeeld toestel** (ADR-0007) wordt er niets bewaard.

**Hoe wissen.** Op het startscherm met "Lijst met recente plannen wissen", met Bestand > Gegevens van dit toestel wissen (wist alles van binnenzak in deze browser), via de browserinstellingen (sitegegevens van `app.binnenzak.be` wissen), of centraal door de modus gedeeld toestel op te leggen.

## 9. Privacy en netwerk (ADR-0001)

- Er komt **geen netwerkverkeer** bij: geen `fetch`, geen nieuw domein, geen wijziging aan de CSP of de allowlist van de privacy-guard.
- Er gaat **niets naar onze servers**, ook niet naar de licentie-API: geen telling van recente documenten, geen tijdstippen.
- Logs en fouten van de module bevatten alleen een vaste bewerking (`add`, `list`, `remove`, `clear`, `open`) en een foutnaam uit de allowlist (`safeErrorName`). Nooit een `key`, een `id`, een titel of de boodschap van een browserfout.
- Het diagnoserapport (B-16) mag hoogstens het **aantal** verwijzingen bevatten, nooit de verwijzingen zelf.

## 10. Foutgevallen

| Geval | Gedrag van de module | Gedrag van het startscherm (#104) |
|---|---|---|
| Modus `shared` | `list` → `[]`; `add`, `remove`, `clear` → niets, slagen; `indexedDB.open` wordt niet opgeroepen | Geen "Verder" |
| Geen IndexedDB (`indexedDB` ontbreekt of `null`) | `RecentError('niet-ondersteund')` | Lege lijst, geen "Verder", geen melding (de app meldt het opslagprobleem al met `app.storageUnavailable`) |
| `open` faalt (privévenster, quota, `UnknownError`) | `RecentError('opslag-mislukt')`, log `('open', <foutnaam>)` | Lege lijst |
| `open` geblokkeerd (ander tabblad met oudere versie) | `RecentError('opslag-mislukt')`, log `('open', 'Blocked')` | Lege lijst |
| `add` met ongeldige `kind` of `key` | `RecentError('ongeldige-invoer')`, niets geschreven, geen log van de waarde | Programmeerfout: niet tonen, wel in de test |
| `add` faalt in de transactie (`QuotaExceededError`) | `RecentError('opslag-mislukt')`, niets geschreven (transactie afgebroken) | Niets tonen: het plan zelf is wel bewaard, de lijst is een gemak |
| Ongeldig record in de database | Overslaan in `list` | n.v.t. |
| Verwijzing naar een document dat niet meer bestaat | n.v.t. (de module kent de documenten niet) | `remove(id)`, volgende proberen (§5.4) |
| `remove` van een onbekend id | Slaagt | n.v.t. |
| Database verwijderd terwijl de module open is (`wipeOrigin`, ander tabblad) | Sluit de verbinding bij `versionchange`; de volgende oproep opent opnieuw (in `personal`) en ziet een lege lijst | Lege lijst |

`RecentError.message` is een vaste tekst per code, zonder waarden uit de invoer of uit de database.

## 11. Beveiligingsoverwegingen

- **Geen inhoud en geen namen in de lijst** (§4.2) is de belangrijkste maatregel; het tijdstip blijft een beperkt gebruiksgegeven (§5.2). De validatie van `key` als UUID en van `app` als patroon zorgt dat er ook door een bug geen naam in kan.
- **Andere code op dezelfde origin** (de launcher, een andere app, of een XSS-aanval) kan de lijst lezen. Dat is aanvaardbaar omdat ze geen inhoud of namen bevat; tegen XSS beschermen de CSP en de sanitizer (versleuteling §1.2 punt 2).
- **Gedeeld toestel:** fail-closed. Is de modus onzeker, dan beslist `resolveDevicePolicy` (#13) al voor `shared`; de module leest alleen het resultaat.
- **Tijdstippen** verraden gebruik. Daarom alleen lokaal, en niet bij elke autosave bijgewerkt (§4.4). Afronden op de minuut overwogen en verworpen: dan is de volgorde van twee plannen uit dezelfde minuut niet meer te bepalen, en de winst is klein.
- **Geen eigen cryptografie:** de module versleutelt niets. Komt er ooit een veld met persoonsgegevens, dan via `encryptRecord` van #12 (WebCrypto), niet zelf.
- **Geen `eval`, geen dynamische import**, geen `innerHTML` in de module.

## 12. Testgevallen

### 12.1 Eenheidstests (Vitest, `fake-indexeddb`), `packages/core/src/recent.test.ts`

1. **Toevoegen en ophalen:** `add({ kind: 'indexeddb', key: <uuid> })` → `list()` geeft één `RecentRef` met `app`, `kind`, `key`, `id = app:kind:key` en `at` gelijk aan `now().toISOString()`.
2. **Volgorde:** drie keer `add` met oplopende `now` → `list()` nieuwste eerst.
3. **Dubbels:** twee keer dezelfde `key` met een andere `now` → één record, met de laatste `at`.
4. **Maximaal aantal:** 11 verschillende `key`s → `list()` heeft er 10, de oudste is weg; in de database staan er ook 10 (`getAll` op `refs`).
5. **Per app gescheiden:** `createRecentStore({ app: 'a' })` en `{ app: 'b' }` op dezelfde factory → elk ziet alleen zijn eigen; 10 van `a` verdringen niets van `b`; `clear()` van `a` laat `b` staan.
6. **Verwijderen:** `remove(id)` → weg; `remove` van een onbekend id slaagt.
7. **Alles wissen:** `clear()` → `list()` leeg; ook na `close()` en een nieuwe `createRecentStore` op dezelfde factory.
8. **Na `wipeOrigin`:** `add`, dan `wipeOrigin({ indexedDB: factory, knownDatabases: [RECENT_DATABASE] })` → `ok: true` (niet geblokkeerd: de module sloot zelf); een nieuwe store op dezelfde factory → `list()` leeg.
9. **`shared`, API:** `mode: () => 'shared'` → `add` slaagt, `list()` geeft `[]`, `remove` en `clear` slagen.
10. **`shared`, database:** met een spy op `factory.open` → nooit opgeroepen; `factory.databases()` bevat `binnenzak-recent` niet.
11. **Wissel naar `shared` tijdens de sessie:** eerst `personal` met één record, dan `mode` → `shared` → `list()` geeft `[]` en `add` schrijft niets (controle met een aparte verbinding op de database).
12. **Alleen de velden uit de spec:** `add({ kind, key, title: 'Sam Peeters', inhoud: {...} } as never)` → het ruwe record in `refs` heeft exact de sleutels `id, v, app, kind, key, at`; `JSON.stringify` van alle records bevat `Sam Peeters` niet.
13. **Validatie:** `key` die geen UUID is (bv. `'Sam Peeters'`), een onbekende `kind`, een `app` met hoofdletters → `RecentError('ongeldige-invoer')`, niets geschreven.
14. **Geen titel in fouten en logs:** met een `log`-spy en een `console`-spy: ongeldige invoer met `key: 'Sam Peeters'`, een factory die bij `open` faalt met een fout waarvan `name` en `message` `Sam Peeters` bevatten → de boodschap van de `RecentError`, alle `log`-argumenten en alle console-oproepen bevatten `Sam Peeters` niet.
15. **Ongeldige records:** handmatig een record met `v: 2`, een met een extra veld en een met een ongeldige `key` in `refs` zetten → `list()` slaat ze over, zonder fout.
16. **Geen IndexedDB:** `indexedDB: null` → `RecentError('niet-ondersteund')` bij `list` en `add`.
17. **Geen netwerk:** een test leest `recent.ts` als tekst en controleert dat `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket` en `EventSource` er niet in voorkomen.

### 12.2 Bij #104 (niet in #103)

- E2E (Playwright, Chromium): eerste start → startscherm; nieuw plan, herladen → het plan opent meteen; Bestand > Start → "Verder met je laatste plan" met de titel; in de shared-build geen "Verder" en na afmelden geen `binnenzak-recent` in `indexedDB.databases()`.
- Toetsenbord en axe op het startscherm.
- Manueel op Safari (macOS en iPadOS): §7.2.

## 13. Buiten scope

- De start-UI zelf (#104), de launcher (#106), sjablonen (#27).
- Bestandshandles (`kind: 'file'`): niet in v1 (ADR-0015).
- Cloudverwijzingen (`kind: 'connector'`), bij #21–#23.
- Een lijst met meer dan één lokaal document in Gezinsplan: de app heeft vandaag één huidig document.
- Synchroniseren van de lijst tussen toestellen: kan niet zonder server, en dat willen we niet (ADR-0001).

## 14. Open vragen voor een mens

Beslist op 2026-12-15 door de PO (PR #114): de goedkeuring van deze spec, ADR-0015 (geen bestandshandles in v1) en B-30 (geen titel, maximaal 10 per app, eigen database `binnenzak-recent`).

Nog open, geen van beide blokkeert de kern (#103):

1. De teksten van §3.1, vooral `start.regels.cloud.1` ("of op dit toestel als je dat zo kiest"): B-03 zegt dat lokaal alleen kan als de organisatie het toelaat. Moet die zin per organisatie verschillen?
2. Het gedrag van Safari bij het wissen van sitegegevens (§7.2) is niet geverifieerd.

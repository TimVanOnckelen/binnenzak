# binnenzak: architectuur voor een suite van privacy-first zorgtools

> Werkdocument, versie 0.5 (december 2026). Beslissingen uit de specs-quiz: zie [`specs/beslissingen.md`](specs/beslissingen.md). Architectuurbeslissingen met hun motivatie: zie [`adr/`](adr/README.md). Nieuw: naam binnenzak (§2); samenwerken in lagen (§6.4); lichtgewicht SaaS-laag voor SSO en licenties (§7); positionering en meerwaarde (§15)
> Vertrekpunt: de bestaande app **Gezinsplan**

---

## 1. Visie in één zin

**Kleine, gerichte hulpmiddelen voor zorgverleners in de jeugdhulp en de gehandicaptenzorg. De inhoud blijft altijd bij de zorgverlener: op het eigen toestel of in de eigen cloud van de organisatie, nooit op onze servers.**

We zijn een *gereedschapskist*, geen *archiefkast*. We leveren het gereedschap en de gebruiker brengt zelf de inhoud mee en neemt die ook weer mee.

---

## 2. Naam

### Gekozen: **binnenzak**, apps voor de zorg

- **Wat in je binnenzak zit, is van jou.** Persoonlijk, veilig en altijd bij je. De naam vertelt meteen het privacyverhaal: de gegevens zitten in jouw binnenzak, niet bij ons.
- **Het zakmes erin:** een suite van kleine, handige tools die je altijd bij je hebt. Het zakmes blijft een beeld, zonder mes in naam of logo: in de jeugdhulp en de gehandicaptenzorg is een mes beladen.
- **Schrijfwijze:** altijd in kleine letters, ook aan het begin van een zin. Apps heten *binnenzak Gezinsplan*, *binnenzak Netwerkkaart*, ...
- **Huisstijl:** zie het design system "binnenzak" (kleuren `jas` en `voering`, Atkinson Hyperlegible Next, de zakvorm als motief).

### Afgevallen

| Naam | Waarom niet |
|---|---|
| **binnenzak** | "Iets binnenzaks doen" betekent in Vlaanderen iets ernaast of onder de radar doen. Verkeerde bijklank voor een product dat op vertrouwen draait |
| **Kapstok**, **Handvat**, **Zorggerei** | Sterk, maar minder persoonlijk dan binnenzak |
| **Uitklap**, **Plooi**, **Vouw** | In de goede richting (het uitklappen van een zakmes), maar het gevoel zat er nog niet |
| **Houvast**, **Kompaan** | Al in gebruik door zorgorganisaties |
| **Zorgzakmes** | Een mes in de naam valt verkeerd in de sector |

**Nog te doen voor de lancering:** merkregister (BOIP voor de Benelux), domeinen (`binnenzak.be`, `.app`, `.nl`) en een korte toets bij hulpverleners in Vlaanderen en Nederland ("waar denk je aan bij binnenzak?").

---

## 3. Architectuurprincipes

Deze principes zijn de "grondwet" van de suite. Elke nieuwe feature wordt eraan getoetst.

1. **Geen inhoud op onze servers.** Onze infrastructuur levert de app-code en beheert alleen *wie* een licentie heeft (controlevlak, zie §7). Er is geen database met dossierinhoud, geen API die inhoud aanneemt en geen eigen wachtwoorden: gebruikers melden zich aan via SSO van hun organisatie.
2. **Bring your own storage.** Gegevens staan op één van drie plaatsen, en de gebruiker kiest zelf:
   - het eigen toestel (browseropslag),
   - een bestand dat de gebruiker zelf bewaart (export/import),
   - de eigen cloud van de organisatie (Microsoft 365 / Google Workspace), rechtstreeks vanuit de browser.
3. **Afdwingbaar, niet alleen beloofd.** Privacy wordt technisch afgedwongen (Content Security Policy, geen trackers, open broncode), zodat een organisatie of DPO het zelf kan nakijken.
4. **Offline first.** Elke app werkt zonder netwerk na de eerste keer laden (PWA). Dat is handig op huisbezoek en bewijst meteen dat er niets naar buiten moet.
5. **Open bestandsformaat.** Gegevens zitten nooit opgesloten in de app: het formaat is gedocumenteerd, geversioneerd en leesbaar (JSON).
6. **Klein en gericht.** Elke app lost één taak goed op. Wat gedeeld wordt (opslag, export, huisstijl, login), zit in gedeelde bouwstenen.
7. **Zelf te hosten.** Een organisatie kan de hele suite op haar eigen domein draaien. Ze hoeft ons dan zelfs niet te vertrouwen voor het uitleveren van de code.

---

## 4. Overzicht

```mermaid
flowchart LR
    subgraph Browser["Browser / PWA op toestel zorgverlener"]
        Shell["binnenzak-shell<br/>(launcher, instellingen)"]
        A1["Gezinsplan"]
        A2["Netwerkkaart"]
        A3["Dagplanner"]
        Core["@binnenzak/core<br/>bestandsformaat · opslag · crypto · export"]
        Conn["@binnenzak/connectors<br/>M365 · Google · lokaal bestand"]
        Local[("IndexedDB / OPFS<br/>(optioneel versleuteld)")]
        Shell --- A1 & A2 & A3
        A1 & A2 & A3 --> Core --> Conn
        Core --> Local
    end

    Static["Statische hosting<br/>(EU-provider, bv. Scaleway / OVH / Bunny)<br/>alleen code, geen data"]
    M365["Microsoft 365 van de organisatie<br/>OneDrive · SharePoint"]
    GWS["Google Workspace van de organisatie<br/>Drive"]
    File["Bestand op schijf<br/>.binnenzak"]

    Lic["Licentie-API (controlevlak)<br/>alleen tenant, seats, abonnement"]
    IdP["SSO: Entra ID / Google"]

    Static -. "laadt app-code (1x, daarna offline)" .-> Browser
    Shell -- "SSO-login" --> IdP
    Shell <-- "licentietoken, geen inhoud" --> Lic
    Conn <-- "OAuth + Graph API<br/>rechtstreeks vanuit browser" --> M365
    Conn <-- "OAuth + Drive API<br/>rechtstreeks vanuit browser" --> GWS
    Conn <--> File
```

**Het belangrijkste kenmerk:** er loopt geen pijl met inhoud van de browser naar onze hosting of licentie-API. Alle inhoud gaat tussen de browser en opslag die de gebruiker of de organisatie zelf beheert. De licentie-API weet alleen *dat* iemand van organisatie X een seat heeft.

---

## 5. Bouwstenen

### 5.1 Monorepo-structuur

```
binnenzak/
├── apps/
│   ├── shell/            # launcher, instellingen, "verbind je opslag"
│   ├── gezinsplan/       # huidige app, gemigreerd
│   ├── netwerkkaart/
│   ├── admin/            # beheerportaal (seats, abonnement, facturen)
│   └── ...
├── services/
│   └── license-api/      # controlevlak: SSO-tokens in, licentietokens uit (§7)
├── packages/
│   ├── core/             # bestandsformaat, schema-migraties, opslag-API, crypto
│   ├── connectors/       # local-file, indexeddb, m365, google
│   ├── ui/               # gedeeld design system (Chakra-thema, componenten)
│   ├── license/          # licentietoken ophalen, lokaal verifiëren, grace-periode
│   ├── export/           # PDF / PNG / SVG / DOCX-export, client-side
│   └── privacy-guard/    # CSP-config, lint-regels, runtime netwerk-check
└── docs/
```

Tooling: pnpm workspaces met Vite. De apps blijven los te bouwen en los te deployen, maar delen de packages.

**Opslag, versleuteling en ontgrendelen (#172).** Wat elke app nodig heeft om lokaal te bewaren, staat in de packages, geparametriseerd op de app-ID. Wat een app eigen is (het model, undo, de migratie uit oude opslag, de teksten), blijft in de app. De verdeling:

- `core`: pure logica, zonder React en zonder connectors. `storage.ts` (`StorageLike`, `NO_STORAGE`, `getLocalStorage`), `sessionFlag.ts` (een vlag in `sessionStorage`, waarde altijd `1`), `deviceSession.ts` (het einde van een sessie in de modus `shared`, met de databases van de app als parameter) en `recentLast.ts` ("Verder met je laatste plan").
- `connectors`: alles wat een `LocalStore` samenstelt. `appStorage.ts` (`appDatabases(app)`, voor de cookieverklaring van een app), `appKeyring.ts` (de sleutelring, lui), `fileLink.ts` (koppeling met een bestand en foutcodes) en `documentPersistence.ts` (etag, `current`, `encryptedOrigin`, wachtrij, conflict, wissen). Waarom niet in `core`: `connectors` hangt al af van `core`, dus dat zou een cyclus geven.
- `ui`: React. De hooks in `src/sessie/` en de schermen `UnlockScreenView`, `PassphraseDialogView`, `PasskeySettingsView`, `IdleWarning`, `SessionEndedView` en `SharedDeviceBadgeView`, zonder eigen zinnen (de app geeft `texts`).
- De app houdt de singleton van de sleutelring (één per tabblad), haar databasenamen en `localStorage`-sleutels, de Vite-define van het toestelbeleid, en dunne wrappers met dezelfde namen als vroeger.

De packages `core`, `connectors`, `ui` en `export` hebben geen netwerkcode: de privacy-guard (controle `netwerkcode`) en ESLint bewaken dat (§8).

### 5.2 Het bestandsformaat (`.binnenzak`)

Eén gemeenschappelijke "envelop" voor alle apps, vastgelegd in [ADR-0003](adr/0003-bestandsformaat-binnenzak-envelop.md). De volledige spec, met de JSON Schema's, de foutcodes en de import van het oude `.gpl`, staat in [`docs/specs/bestandsformaat.md`](specs/bestandsformaat.md). Het oude `FamilyPlan` wordt de payload van Gezinsplan (`schemaVersion` 2, zonder `id` en data, die in de envelop staan).

```jsonc
{
  "formatVersion": 1,            // versie van de envelop
  "app": "gezinsplan",           // welke app dit opent
  "schemaVersion": 2,            // versie van de payload, met migraties
  "kind": "document",            // of "template" (B-18)
  "id": "3f0c6a8e-6d1b-4b7e-9a51-2b9a0f4c1d22",
  "createdAt": "2026-12-14T10:00:00.000Z",
  "updatedAt": "2026-12-14T11:30:00.000Z",
  "lock": null,                  // { by, at, expiresAt } (#23)
  "history": [],                 // { by, at, summary }, max. 200 (#24)
  "comments": [],                // { id, nodeId, by, at, text, resolved } (#24)
  "encryption": null,            // of { alg, kdf, params, iv, keyRef } (#12)
  "payload": { /* app-specifieke inhoud */ }
}
```

- **Eén extensie en MIME-type** voor alle apps: `.binnenzak`, `application/vnd.binnenzak+json` (B-20). Het veld `app` beslist welke app het bestand opent.
- **Code:** `packages/core` (alias `@binnenzak/core`, tot de monorepo van #9 er is) bevat de envelop, de runtime-validatie en de migratierunner. De JSON Schema's en fixtures staan in `packages/core/schema/` en `packages/core/fixtures/` (CC BY 4.0). Het Gezinsplan-deel staat in `src/format/`.
- **Lokaal bewaren:** sinds #11 in IndexedDB (database `binnenzak-gezinsplan`), via de `indexeddb`-connector (§5.3). Een oud plan in `localStorage` (`gezinsplan_document` of `gezinsplan_autosave`) wordt bij de eerste start eenmalig overgezet (spec §5.1, `apps/gezinsplan/src/format/storageMigration.ts`).
- **Migraties:** elke app levert `migrate(fromVersion, payload)`. Oude bestanden blijven dus altijd te openen.
- **Versleuteling zonder drempel** (WebCrypto, AES-GCM, B-04):
  - **Lokaal standaard:** een niet-exporteerbare toestelsleutel. De gebruiker merkt er niets van, maar wie de bestanden van de schijf kopieert, kan ze niet lezen.
  - **Optioneel:** ontgrendelen met een passkey (Windows Hello, Touch ID of Face ID via de PRF-extensie van WebAuthn), dus zonder wachtwoord om te onthouden.
  - **Losse bestanden** die je doorstuurt (USB-stick, mailbijlage) kunnen met een wachtwoordzin. Wij kennen die niet en kunnen ze niet herstellen. Dat staat duidelijk in de UI.
  - **Gedeelde toestellen** (B-01): daar blijft niets lokaal. De organisatie stelt dat in.
- **Afbeeldingen ingebed** als data-URL, niet als externe link (zie §9), verkleind tot 1600 px. Waarschuwing vanaf 5 MB, harde limiet van 10 MB.

### 5.3 Opslag-API (connectors)

Elke app praat met één interface en weet niet waar de data echt staat (ADR-0002 punt 3). Code: `packages/connectors` (`@binnenzak/connectors`, sinds #11).

```ts
type ConnectorId = 'indexeddb' | 'file' | 'memory'; // later 'onedrive' | 'sharepoint' | 'google'

interface StorageConnector {
  readonly id: ConnectorId;
  capabilities(): Capabilities;          // list, delete, conflictDetection, overwrite, native?
  list(): Promise<DocumentRef[]>;        // NotSupportedError als capabilities().list false is
  open(ref?: DocumentRef): Promise<{ ref: DocumentRef; text: string }>; // zonder ref: de gebruiker kiest (file)
  save(text: string, opts?: { ref?: DocumentRef; ifMatch?: string; id?: string; name?: string }): Promise<DocumentRef>;
  delete(ref: DocumentRef): Promise<void>;
}
```

- **De connector bewaart tekst** (de `.binnenzak`-envelop), geen geparst object. Parsen, valideren, migreren en saniteren gebeuren in `@binnenzak/core` en in de app; een connector interpreteert nooit inhoud.
- **`save` zonder `ifMatch` maakt alleen aan.** Overschrijven vraagt de etag van de laatste `open` of `save`; een verouderde etag geeft een `ConflictError`. Er is geen jokerteken.
- **Fouten** hebben een vaste code en boodschap, zonder inhoud of bestandsnaam (ADR-0001).
- **Contracttests** (`src/contract.ts`) draaien tegen elke connector; welke gevallen gelden, volgt uit `capabilities()`.
- De lokale opslag van een app (`LocalStore`: `indexeddb`, `memory`) kan daarbovenop meta, back-ups en atomaire stappen, voor de start en de autosave van een app.
- Sinds #172 staat de volgorde van de autosave zelf ook in `@binnenzak/connectors` (`createDocumentPersistence`): een nieuw document met `saveAtomic` en `metaEquals` op `current`, hetzelfde document met `ifMatch`, de herkomstvlag `encryptedOrigin` in dezelfde transactie (fail-closed bij een leesfout), één bewerking tegelijk, en stoppen bij een conflict (ADR-0006). De sleutelring (`createAppKeyring`) stelt de versleutelde opslag samen; Het wissen in `shared` kent de databases van elke app op de origin: `ORIGIN_DATABASES` in `@binnenzak/core` (`originDatabases.ts`), dezelfde lijst voor de shell en elke app (ADR-0007, B-58). Een app met opslag moet daar in `STORAGE_APP_IDS` staan; `appDatabases(app)` weigert anders.

| Connector | Waar staat de data | Gebruik |
|---|---|---|
| `indexeddb` | IndexedDB in de browser, één database per app (`binnenzak-<app>`) | Standaard, werkt meteen, ook offline. Conflictdetectie tussen tabbladen in één transactie |
| `file` | Bestand op schijf: File System Access API (Chrome, Edge), met download/upload als terugval (Safari, iOS, Firefox) | Delen, archiveren, overdracht. Native: terugschrijven met `ifMatch`; terugval: elke save is een nieuwe download |
| `memory` | Alleen in het geheugen van het tabblad | Tests, en de modus "gedeeld toestel" (B-01, ADR-0007, #13): daar is het de enige lokale opslag, en er is geen migratie uit `localStorage` |
| `onedrive`, `sharepoint` | OneDrive of SharePoint-bibliotheek van de organisatie | Organisaties met Microsoft 365 (#21–#22) |
| `google` | Google Drive van de organisatie | Organisaties met Google Workspace (#23), na de pilot |

### 5.4 Shell en PWA

- **Launcher** met tegels per app, een overzicht van "recente documenten" (alleen verwijzingen, lokaal bewaard) en een keuze voor de standaardopslag.
- **Service worker** cachet alle app-code, zodat alles offline werkt.
  - **Eis uit #13 (ADR-0007):** in de modus "gedeeld toestel" cachet de service worker alleen de app-shell (HTML, JS, CSS, eigen afbeeldingen), nooit gegevens, documenten of antwoorden van een API. De caches moeten gewist kunnen worden met `caches.keys()` en `caches.delete()`: `wipeOrigin` in `@binnenzak/core` wist bij afmelden alle caches van de origin, en de e2e-test `gedeeld-toestel.spec.ts` controleert dat Cache Storage daarna leeg is.
  - **Eis aan de aanmelding (#21):** in de modus "gedeeld toestel" staat de MSAL-cache in `sessionStorage`, nooit in `localStorage`. Bij afmelden en inactiviteit wordt `sessionStorage` gewist; bij de start niet, zodat herladen de aanmelding niet verliest. Let op: Chrome herstelt `sessionStorage` bij "gesloten tabblad heropenen". #21 moet dat opvangen (bijvoorbeeld tokens zonder herstel of een korte levensduur).
- **Toestelmodus** (`personal` of `shared`, ADR-0007, #13) komt bij de build uit de `config.json` van de organisatie, en later uit de licentietoken (#18-20). `shared` wint altijd. De config wordt bewust **niet** bij runtime opgehaald: dat vraagt `connect-src 'self'`, wat §8.1 en ADR-0002 uitsluiten. Handleiding voor IT: [`docs/it/gedeeld-toestel.md`](it/gedeeld-toestel.md).
- **Hosting op één origin met paden** (`app.binnenzak.be/gezinsplan`). Zo delen alle apps één login en één lokale opslag. De IndexedDB krijgt per app een eigen namespace.

---

## 6. Integratie met Microsoft 365 en Google

### 6.1 Uitgangspunt: browser praat rechtstreeks met de cloud

Er is **geen backend die tokens of bestanden doorgeeft.** De browser doet de OAuth-login (Authorization Code + PKCE, de standaard voor single-page apps) en roept de API van Microsoft of Google zelf aan. Tokens blijven in het geheugen of in sessionStorage van de browser.

```mermaid
sequenceDiagram
    participant U as Zorgverlener (browser)
    participant IdP as Microsoft Entra ID / Google
    participant API as Graph API / Drive API
    participant H as binnenzak-hosting
    H-->>U: statische app-code (geen data)
    U->>IdP: login (OAuth 2.0 + PKCE)
    IdP-->>U: access token (blijft in browser)
    U->>API: bestand lezen/schrijven met token
    API-->>U: inhoud
    Note over H: binnenzak ziet geen token<br/>en geen inhoud
```

### 6.2 Microsoft 365

- **App-registratie** in Entra ID: multi-tenant, type "Single-page application", via MSAL.js.
- **Minimale rechten (scopes):**
  - `Files.ReadWrite.AppFolder`: alleen een eigen map *Apps/binnenzak* in de OneDrive van de gebruiker. Dat is de beste keuze om mee te starten.
  - Later, voor gedeelde teamdossiers: `Sites.Selected`, waarmee de beheerder per SharePoint-site toegang geeft. Vermijd brede scopes zoals `Files.ReadWrite.All`.
- **Admin consent:** veel zorgorganisaties staan alleen apps toe die een beheerder goedkeurt. Zorg voor een korte "IT-handleiding" met de scopes, de redirect-URI's en een verklaring dat er geen data naar ons gaat.
- **Organisaties die zelf hosten** kunnen hun eigen app-registratie gebruiken (client-id via `config.json`). Dan staat er van ons niets meer tussen.

### 6.3 Google Workspace

- **Google Identity Services** (token model) met de **`drive.file`**-scope: de app ziet alleen bestanden die ze zelf maakte of die de gebruiker opende via de Google Picker.
- Voordeel: `drive.file` is geen "restricted" scope, dus er is geen dure security-audit van Google nodig.
- Nadeel: in de browser krijg je geen refresh token, dus ongeveer elk uur stil of met één klik opnieuw aanmelden. Voor dit gebruik is dat aanvaardbaar.

### 6.4 Samenwerken

"Kunnen we hier samen aan werken?" wordt een van de eerste vragen. Achter die vraag zitten meestal heel verschillende noden. Vraag daarom eerst door wat de gebruiker precies bedoelt. We bouwen in lagen en gaan pas naar een zwaardere laag als de vraag aantoonbaar bestaat.

| Wat bedoelt de gebruiker? | Laag | Raakt onze server de inhoud? |
|---|---|---|
| "Mijn collega moet verder kunnen", overdracht, nalezen door een teamleider | 1. Niet tegelijk, via de cloud van de organisatie | Nee |
| "We bekijken het samen tijdens een overleg of met het gezin" | 2. Presentatiemodus | Nee |
| "We typen tegelijk in hetzelfde plan" | 3. Real-time via een versleutelde relay | Alleen versleutelde gegevens, niet leesbaar |
| "Het gezin moet het plan kunnen zien" | 4. Delen met gezinnen | Nee |

#### Laag 1: niet tegelijk, via de cloud van de organisatie (standaard)

Dit dekt naar schatting het grootste deel van de vraag.

- **Gedeeld bestand.** Het `.binnenzak`-bestand staat in een gedeelde map in SharePoint/Teams (`Sites.Selected`) of in een gedeelde Google Drive. Wie toegang heeft, regelt de organisatie zelf met haar bestaande groepen en rechten.
- **Conflicten detecteren.** Bij openen onthoudt de app de eTag (Graph) of de `version` (Drive). Bij opslaan stuurt ze `If-Match` mee. Werd het bestand intussen gewijzigd, dan weigert de cloud het opslaan, en de app opent een scherm om beide versies samen te voegen. Daarin staan de wijzigingen per veld naast elkaar en kiest de gebruiker welke versie blijft.
- **Optioneel vastzetten.** Het bestand kan even op slot terwijl iemand het bewerkt: SharePoint-checkout, of een lock-veld in de envelop met naam en tijdstip. Na een time-out valt het slot vanzelf weg.
- **Opmerkingen en geschiedenis in het bestand zelf.** De envelop krijgt `comments[]` (opmerking per veld, met auteur en tijdstip) en `history[]` (wie vulde wat aan en wanneer). De auteursnaam komt uit het M365- of Google-account, dus er is geen eigen gebruikersbeheer nodig.
- **Versiegeschiedenis** levert SharePoint of Drive gratis mee. In de app tonen we een link "eerdere versies".

Technisch hoort dit thuis in `@binnenzak/core` (merge-logica, comments) en `@binnenzak/connectors` (eTag/If-Match), zodat elke app het meteen krijgt.

#### Laag 2: "samen in gesprek", de presentatiemodus

Vaak wil men niet samen *typen*, maar samen *kijken*: in een teamoverleg of in een gesprek met het gezin. Een **presentatiemodus** maakt dat mogelijk: groot lettertype, rustige weergave, gevoelige velden verborgen en stap voor stap door het plan. Je deelt die via Teams of Meet, of toont ze op een groot scherm. Dat is goedkoop om te bouwen en sluit aan bij hoe gesprekken vandaag al verlopen.

#### Laag 3: real-time samenwerken via een end-to-end versleutelde relay (alleen als het echt nodig is)

- **Techniek.** Een CRDT (Yjs) houdt het document consistent. Een kleine relay-server stuurt de wijzigingen door, versleuteld met AES-GCM. De sleutel zit in het **fragment van de link** (`#key=…`). De browser stuurt dat deel nooit naar een server. Excalidraw werkt op dezelfde manier.
- **Wat de server ziet:** versleutelde gegevens, een sessie-ID, IP-adressen en tijdstippen. Hij **bewaart niets**: de sessie bestaat alleen in het geheugen en het eindresultaat wordt opgeslagen in de cloud van de organisatie (laag 1).
- **Eerlijk communiceren.** Dit is technisch gezien geen "nooit op onze servers" meer, wel "nooit *leesbaar* op onze servers". Het hoort zo in de DPIA en in de documentatie. Het staat standaard uit, de organisatie zet het zelf aan, en het kan een betalende extra zijn.
- **Alternatieven:**
  - **Peer-to-peer met WebRTC.** Er gaat geen inhoud via ons, maar het is in netwerken van organisaties vaak onbetrouwbaar en heeft toch een signaling-server en TURN nodig.
  - **Relay in de tenant van de organisatie** (Azure Fluid Relay of onze relay als container in hun Azure). Er gaat dan niets via ons, maar de installatie is zwaarder. Dat is interessant voor grote voorzieningen in de organisatiemodus (roadmap fase 5).

#### Laag 4: delen met gezinnen en externen

- **PDF-export** (bestaat al) is de standaard en past bij hoe plannen vandaag gedeeld worden.
- **Link die enkel lezen toelaat, met de inhoud in het fragment.** De volledige inhoud zit versleuteld en gecomprimeerd in het fragment van de link. Er komt niets op een server, maar de lengte is beperkt en wie de link heeft, kan het plan lezen. Daarom gebruiken we zo'n link alleen met een wachtwoordzin of een vervaldatum, die in de app staat.
- **Gastaccess** via de M365- of Google-tenant van de organisatie (gast uitnodigen op het bestand) is mogelijk, maar zwaar voor gezinnen. Dat laten we aan de organisatie over.

---

## 7. Lichtgewicht SaaS-laag: identiteit en licenties

### 7.1 Twee gescheiden vlakken

Om licenties te kunnen afdwingen, hebben we toch een kleine server nodig. Dat kan zonder het kernprincipe te breken, door de architectuur strikt in twee vlakken te splitsen:

| | **Controlevlak** (binnenzak-cloud) | **Datavlak** (browser + cloud van de organisatie) |
|---|---|---|
| Vraag | *Wie* mag de tools gebruiken? | *Wat* staat er in een dossier? |
| Gegevens | Tenant-ID, pseudonieme gebruikers-ID, aantal seats, abonnementsstatus, laatste activiteit | Gezinsplannen, netwerkkaarten, namen van cliënten, ... |
| Waar | Onze licentie-API (EU-hosting) | Toestel, bestand, OneDrive/SharePoint, Google Drive |
| Ooit samen? | **Nee.** Het controlevlak krijgt nooit inhoud en nooit een token waarmee het inhoud zou kunnen lezen. | |

De regel wordt dus: **wij weten wie een licentie heeft, maar nooit waaraan die persoon werkt.**

### 7.2 Componenten

```mermaid
flowchart LR
    subgraph Org["Organisatie"]
        IdP["Entra ID / Google Workspace<br/>(SSO, groepen, app-rollen)"]
        Store["OneDrive · SharePoint · Drive<br/>(inhoud)"]
    end

    subgraph Browser["Browser zorgverlener"]
        App["binnenzak-apps"]
        Lic["License client<br/>(@binnenzak/license)"]
    end

    subgraph BH["binnenzak-cloud (controlevlak, EU)"]
        API["Licentie-API<br/>(serverless)"]
        DB[("Licentie-DB<br/>tenants · seats · abonnementen")]
        Admin["Beheerportaal<br/>(voor IT/coördinator)"]
        Billing["Facturatie<br/>(v1: manuele factuur)"]
    end

    App -- "1. SSO-login (OIDC + PKCE)" --> IdP
    Lic -- "2. ID/API-token (geen Graph-token!)" --> API
    API --> DB
    API -- "3. Ondertekend licentietoken" --> Lic
    App <-- "inhoud, rechtstreeks" --> Store
    Admin --> API
    Billing -- "webhook: abonnement actief/verlopen" --> API
```

- **Licentie-API:** een handvol endpoints, serverless (bv. Cloudflare Workers met D1, of Azure Functions met PostgreSQL, in een EU-regio). Geen eigen wachtwoorden; alleen tokens van Microsoft of Google.
- **Beheerportaal:** een aparte, kleine app waarin de beheerder van de organisatie seats toewijst, het verbruik ziet en facturen downloadt. Ook dit portaal is een statische app tegen dezelfde API.
- **Facturatie:** in v1 manueel, met een factuur en een overschrijving en daarna activatie in de API (B-13). Online betalen via Mollie (gangbaar in de Benelux) of Stripe komt pas als het aantal klanten het rechtvaardigt.

### 7.3 Single sign-on

- **Alleen SSO, geen eigen accounts.** Aanmelden gebeurt met het werkaccount van de organisatie:
  - **Microsoft Entra ID** (multi-tenant app, OIDC). Hiervoor bestaat de app-registratie uit §6.2 al.
  - **Google Workspace** (OIDC; de `hd`-claim geeft het domein van de organisatie).
  - Later eventueel **generieke OIDC/SAML** voor organisaties met een eigen identiteitsprovider (bv. via een broker als Keycloak of WorkOS). Dat pas doen als er vraag naar is.
- **Eén login, twee doelen, maar gescheiden tokens:**
  - een token voor **onze API** (eigen scope, bv. `api://binnenzak/license.read`) gaat naar de licentie-API;
  - het **Graph- of Drive-token** voor de inhoud blijft in de browser en gaat nooit naar onze server.
  
  MSAL en Google Identity Services kunnen beide tokens uit dezelfde aanmeldsessie halen. De gebruiker logt dus maar één keer in.
- **Tenant-onboarding:** de eerste beheerder van een organisatie geeft *admin consent* en koppelt zo de tenant (`tid`) of het Google-domein aan een abonnement.

### 7.4 Licentiemodel en afdwinging

**Aanbevolen model: licentie per organisatie, met seats per actieve gebruiker.**

1. Een organisatie (tenant) heeft een abonnement in een **staffel** (tot 25, 100 of 500 actieve gebruikers, B-29) en een lijst van ingeschakelde apps of features.
2. **Wie een seat krijgt**, bepaalt de organisatie bij voorkeur zelf in haar eigen identiteitsbeheer:
   - in Entra: *"Gebruikerstoewijzing vereist"* op de enterprise app, plus een app-rol `Binnenzak.User` die aan een groep wordt gegeven. Entra laat dan alleen die mensen binnen, en de rol staat in het token;
   - in Google: een groep of organisatie-eenheid;
   - als alternatief: toewijzen in ons beheerportaal. Er is geen maximum waarna niemand nieuw binnen kan (B-11).
3. Bij het openen vraagt de app een **licentietoken** aan de API. De API controleert het SSO-token, de tenant, het abonnement en de seat, en geeft een **ondertekend JWT** terug (bv. 7 dagen geldig) met de rechten:
   ```jsonc
   {
     "iss": "https://api.binnenzak.be",
     "sub": "<pseudonieme gebruikers-ID>",
     "tid": "<tenant-ID>",
     "plan": "organisatie",
     "features": ["gezinsplan", "netwerkkaart", "m365-opslag", "huisstijl"],
     "exp": 1767312000
   }
   ```
4. De app controleert dat token **lokaal** met onze publieke sleutel. Zo blijven de apps **offline** bruikbaar tot het token verloopt, met daarna nog een korte grace-periode.

**Levensloop van een seat** (interactieve uitleg: `docs/seats.html`):

| Moment | Wat gebeurt er |
|---|---|
| IT zet iemand in de groep | Nog niets: de persoon mag binnen, maar heeft nog geen seat |
| Eerste aanmelding | Seat wordt bezet (pseudonieme ID + "laatst actief"), token 7 dagen |
| Elke volgende aanmelding | Token verlengd, "laatst actief" = vandaag |
| Meer actieve gebruikers dan de staffel | Iedereen krijgt een seat en een token, ook wie nieuw is: **niemand wordt geblokkeerd** (B-11). De beheerder ziet de staffelstatus (`overschreden`, vanaf +25% `zwaar-overschreden`, B-29) en krijgt een melding |
| IT haalt iemand uit de groep | Microsoft/Google weigert de aanmelding; een bestaand token werkt nog tot 7 dagen offline |
| 30 volle dagen geen aanmelding | Seat komt op dag 31 automatisch vrij (`laatst actief < vandaag − 30`, B-28) en telt niet meer mee |
| Beheerder klikt "Vrijgeven" | Seat komt meteen vrij |

Zo hoeft de licentie-API nooit zelf in de groepen van de organisatie te kijken (geen extra Graph-rechten aan serverkant). Facturatie gebeurt met een **vast bedrag per voorziening, in staffels** volgens het aantal actieve gebruikers (B-11). Het seat-mechanisme dient om te tellen en te signaleren: bij overschrijding van de staffel krijgt de beheerder een melding, en de staffel wordt pas bij de volgende verlenging aangepast.

**Staffelmeldingen** (ADR-0013, B-27). De licentie-API berekent de staffelstatus (`GET /v1/tenant` voor de beheerder, spec licentie-API §4.3), maar verstuurt zelf niets en kent geen e-mailadressen (ADR-0005). Een aparte meldingsdienst haalt dagelijks alleen aggregaten op (spec licentie-API §4.7) en mailt het facturatiecontact bij `overschreden` of `zwaar-overschreden`, met een signaal aan ons bij `zwaar-overschreden`. **Begeleiders krijgen geen staffelmelding**: dat is een zaak van de factuur, niet van hun werk (ADR-0013 alternatief C).

**Zacht afdwingen, nooit midden in het werk blokkeren.** In de zorg mag een begeleider niet tijdens een crisisgesprek buitengesloten worden. Daarom:
- Een verlopen abonnement geeft eerst meldingen aan de beheerder, daarna een melding aan de gebruikers. Na **14 dagen gratie** volgt alleen-lezen (B-15). Openen en exporteren blijft altijd mogelijk.
- Meer actieve gebruikers dan de staffel blokkeert nooit iemand en geeft alleen een melding aan de beheerder (B-11, ADR-0013).
- **De eigen data blijft altijd toegankelijk en exporteerbaar.** Een licentie schakelt functies en apps in, maar sluit nooit iemands gegevens op. Dat volgt rechtstreeks uit principe 5.

**Eerlijk over de grenzen:** een app die volledig in de browser draait, kan iemand met genoeg technische kennis altijd omzeilen. Licentie-afdwinging is hier een **drempel en een contractuele afspraak**, geen kopieerbeveiliging. Voor B2B-klanten (organisaties) is dat voldoende; zij betalen voor gemak, integraties, beheer, support en zekerheid.

### 7.5 Minimale gegevens in het controlevlak

| Tabel | Velden | Waarom |
|---|---|---|
| `tenants` | id, provider (`entra`/`google`), externe tenant-ID of domein, naam organisatie, land, aangemaakt op | Abonnement koppelen |
| `subscriptions` | tenant, plan, seats, features, status, begin/einde, betaalreferentie | Licentie bepalen |
| `seats` | tenant, **pseudonieme gebruikers-ID** (`oid` / `sub`), toegekend op, laatst actief | Seats tellen |
| `admins` | tenant, pseudonieme gebruikers-ID, rol | Toegang beheerportaal |
| `audit_log` | wie (pseudoniem), wat (bv. "seat toegewezen"), wanneer | Aantoonbaarheid voor de klant |

**We slaan geen namen of e-mailadressen van gebruikers op.** Het beheerportaal toont toch namen: de browser van de beheerder zoekt de pseudonieme ID's zelf op via Graph of de Google Directory API. Die namen komen dus nooit op onze server. Alleen voor facturatie bewaren we de contactgegevens van de organisatie (facturatieadres, btw-nummer, contactpersoon).

**Bewaartermijnen:** een seat zonder activiteit verdwijnt na 90 dagen. Tenantgegevens verdwijnen na het einde van het contract, behalve wat de boekhoudwetgeving vereist (facturen).

### 7.6 API-oppervlak

| Endpoint | Wie | Doel |
|---|---|---|
| `POST /v1/license/token` | gebruiker | SSO-token in, licentietoken uit |
| `GET /v1/.well-known/jwks.json` | iedereen | Publieke sleutels om licentietokens te controleren |
| `POST /v1/tenants/onboard` | eerste beheerder | Tenant koppelen na admin consent |
| `GET/PUT /v1/admin/seats` | beheerder | Seats bekijken, toewijzen, intrekken |
| `GET /v1/admin/subscription` | beheerder | Plan, verbruik, facturen |
| `POST /v1/billing/webhook` | betaalprovider | Status van het abonnement bijwerken |

**Privacy als contract in de code:**
- Alle request-bodies worden gevalideerd tegen een strikt schema zonder vrije tekstvelden. Onbekende velden worden geweigerd en de maximale grootte is klein (bv. 2 KB). Zo kan er zelfs per ongeluk geen dossierinhoud naar de API gaan.
- De API weigert elk token met een Graph- of Drive-audience. Als zo'n token toch binnenkomt, wordt het niet gelogd.
- Er wordt geen request-body gelogd, alleen methode, endpoint, status en een pseudonieme tenant-ID.

### 7.7 Source-available en licenties: hoe gaat dat samen?

Gekozen (B-12): **Functional Source License (FSL)**, die na 2 jaar automatisch Apache-2.0 of MIT wordt.
- **De code is publiek**, zodat IT en de DPO kunnen controleren dat er geen inhoud weglekt. Intern gebruik en audits zijn toegelaten.
- **Een concurrerende dienst** mag er niet mee gebouwd worden. Zo kan iemand binnenzak niet integraal kopiëren en als eigen SaaS verkopen.
- **De betaalde dienst** is wat de organisatie koopt: SSO, het beheer, de M365-integratie met onze app-registratie, updates, support en een verwerkersovereenkomst.
- **Een gratis niveau** voor individuele zorgverleners (B-10): lokaal gebruik zonder login en zonder cloud-connectors.
- Laat de licentie juridisch nakijken voor de publieke lancering, in het bijzonder voor gebruik door een vzw (Q-05).

---

## 8. Privacy afdwingen: de "privacy guard"

Dit maakt het verschil tussen *"wij beloven het"* en *"je kan het zelf controleren"*.

1. **Strikte Content Security Policy** in de hosting-headers. Stand (#2), als HTTP-header via de Edge Rules van Bunny; enige bron is `hosting/security-headers.json`, de handleiding staat in `docs/hosting/bunny.md`:
   ```
   default-src 'self';
   script-src 'self';
   style-src 'self';
   img-src 'self' data: blob:;
   font-src 'self';
   connect-src https://api.binnenzak.be https://graph.microsoft.com https://login.microsoftonline.com
               https://www.googleapis.com https://oauth2.googleapis.com;
   frame-ancestors 'none';
   object-src 'none';
   base-uri 'self';
   form-action 'none'
   ```
   Daarnaast: HSTS (een jaar, zonder `includeSubDomains`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, een `Permissions-Policy` die camera, microfoon en locatie uitzet, en `Cross-Origin-Opener-Policy: same-origin`.
   De browser blokkeert zo elke poging om data naar een ander adres te sturen, ook bij een bug of een gecompromitteerde dependency. De licentie-API is wel bereikbaar, maar weigert alles wat niet in haar strikte schema past (§7.6). `connect-src` bevat bewust geen `'self'`: ook onze eigen host hoort geen inhoud te krijgen. Geen `'unsafe-inline'`: de app zet daarom geen `<style>`-tags en geen `style`-attributen (geen CSS-in-JS; kolombreedtes van tabellen als `width`-attribuut).
   Komt later, samen met de connectors en SSO: `script-src https://accounts.google.com` en `frame-src https://login.microsoftonline.com https://accounts.google.com https://docs.google.com`. COOP `same-origin` wordt dan herbekeken voor de popup-login van MSAL.
   Playwright controleert in CI dat de CSP een request naar een niet-toegelaten domein blokkeert en dat export en afdrukken met de CSP aan werken (`e2e/csp.spec.ts`). Na elke deploy vergelijkt CI de live headers met de repo. Omdat de header uit manuele Edge Rules komt, zet de build dezelfde policy (zonder `frame-ancestors`, dat in een meta-tag niet werkt) ook als `<meta http-equiv="Content-Security-Policy">` in `index.html`: ontbreekt een Edge Rule, dan blijft de garantie overeind.
2. **Geen trackers, geen analytics met inhoud.** Hooguit tellen we anonieme paginabezoeken zonder cookies, of we laten het helemaal weg.
3. **Source-available** (FSL, §7.7), zodat een DPO of IT-afdeling de code kan nakijken.
4. **Reproduceerbare, ondertekende releases** met vastgezette dependencies (`npm ci`, lockfile) en automatische dependency-audits in CI.
5. **Een "Privacy"-scherm in de app** dat live toont waar de data staat en met welke diensten de app verbonden is.
6. **Lint-regel en CI-check:** een build faalt als er een nieuw extern domein in de code opduikt dat niet op de allowlist staat. Sinds #172 faalt de check ook bij netwerkcode (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `import()` van een URL) in de packages `core`, `connectors`, `ui` en `export`, waar opslag en versleuteling staan. Uitzonderingen alleen per bestand, met een eigen review.

---

## 9. Concrete aandachtspunten in Gezinsplan vandaag

Uit een korte review van de huidige code:

| # | Bevinding | Waarom het telt | Voorstel |
|---|---|---|---|
| 1 | De SVG-export laadt het lettertype via `fonts.googleapis.com` (`MindmapVisualization.tsx`) | Wie de SVG opent, maakt contact met Google, en daarmee lekt het IP-adres | Lettertype zelf hosten en in de SVG inbedden. Stand issue #3: de app gebruikt een systeemlettertype en de export laadt niets extern; de laatste Google-Fonts-verwijzing (`docs/seats.html`) is weg en een test bewaakt dit |
| 2 | De DSL staat afbeeldingen via externe URL toe (`![alt](https://...)`) | Het laden van die afbeelding verraadt aan een derde partij dat het plan geopend wordt | Afbeeldingen bij invoer omzetten naar een data-URL; externe URL's blokkeren via CSP |
| 3 | Het plan staat onversleuteld in `localStorage` | Op een gedeelde pc (bureau, leefgroep) kan de volgende gebruiker het zien | Naar IndexedDB verhuizen, met een optie "versleuteld lokaal bewaren" en een "sessiemodus" die alles wist bij afsluiten. Stand issue #11: het plan staat in IndexedDB, nog onversleuteld; versleuteling volgt in #12 (ADR-0004), de gedeelde modus in #13 (ADR-0007). Stand issue #13: de modus "gedeeld toestel" bestaat, voor zelfhosters via `config.json` bij de build. Het plan staat dan alleen in het geheugen; bij de start, bij afmelden en na inactiviteit (standaard 15 min) wordt alles van de origin gewist (IndexedDB, `localStorage`, `sessionStorage`, Cache Storage), met een Playwright-test als bewijs. Bij afmelden stopt via `BroadcastChannel('gezinsplan-sessie')` ook elk ander open tabblad en wist het zijn geheugen; na inactiviteit wist elk tabblad zichzelf, met een eigen timer. Nog open: de modus via de licentietoken (#18-20), dus ook voor klanten op onze hosting, en de MSAL-cache in `sessionStorage` (#21) |
| 4 | Geen CSP of security-headers in de hostingconfig | Er is geen technische garantie dat data niet weglekt | headers uit §8 in de config van de EU-host (B-05). Stand issue #2: deploy naar Bunny (EU) in plaats van Vercel; CSP en security-headers als Edge Rules (`docs/hosting/bunny.md`), met dezelfde CSP als meta-tag in de build als tweede laag, getest in Chrome met Playwright en na elke deploy live gecontroleerd. Nog open: de Edge Rules, de environment `production` en het domein instellen, de logging uitzetten (menselijke stappen), Vercel verwijderen (uiterlijk 2026-12-31), de score van de scanners, en de schriftelijke antwoorden van Bunny (E1–E5, logs) |
| 5 | De QR-code bevat vrije tekst of een URL | Prima, maar gebruikers kunnen er persoonsgegevens in zetten | Korte hint in de UI |
| 6 | CI draait op Node 18 (end-of-life) | Onderhoud en security | Naar Node 22 LTS. Stand issue #6: CI op Node 22 (`.nvmrc`), met privacy-guard op bron en build (§8.6), `npm audit` en een controle op reproduceerbare builds; releases krijgen gepubliceerde SHA-256-checksums (nog niet ondertekend) |

---

## 10. Juridisch kader (AVG/GDPR): wat deze architectuur oplevert

- Jeugdhulp- en zorggegevens zijn vaak **bijzondere categorieën van persoonsgegevens** (art. 9 AVG, gezondheid) en gaan vaak over **minderjarigen**. Dat is het zwaarste regime.
- Omdat binnenzak **de inhoud niet verwerkt** (er gebeurt geen opslag, doorgifte of inzage aan onze kant), zijn we voor die inhoud **geen verwerker** in de zin van de AVG. Er is dan geen verwerkersovereenkomst nodig voor de inhoud. Dat is een enorme drempelverlaging voor organisaties.
- **Wees wel precies in wat je belooft:** de hosting ziet IP-adressen in de toegangslogs, en ook dat zijn persoonsgegevens. Zeg dus *"wij verwerken geen inhoud of dossiergegevens"*, niet *"wij verwerken niets"*. Kies een hosting in de EU of met beperkte logretentie.
- **De SaaS-laag (§7) verandert dit voor één beperkte set:** voor de licentiegegevens (pseudonieme gebruikers-ID's, tenant, activiteit) zijn we wél verwerker. Er is dus een **verwerkersovereenkomst** nodig, maar die gaat alleen over die licentiegegevens. Dat is een veel kleinere en eenvoudigere overeenkomst dan voor dossierdata, en de bijlage met categorieën van gegevens past op een halve pagina.
- Bij M365- of Google-opslag valt de data onder de **bestaande overeenkomsten van de organisatie** met Microsoft of Google. binnenzak voegt geen nieuwe partij toe.
- **Lever een DPIA-bouwsteen mee:** één pagina die een organisatie kan overnemen in haar eigen DPIA (dataflows, scopes, wat er niet gebeurt).

---

## 11. Wat bewust *niet* kan, en het alternatief

| Wens | Waarom niet in de basis | Alternatief binnen de principes |
|---|---|---|
| Eigen account met wachtwoord bij binnenzak | Wachtwoorden en profielen beheren is een extra risico en extra werk | SSO met het M365- of Google-account; wij bewaren alleen een pseudonieme ID voor de licentie (§7) |
| Synchronisatie tussen toestellen | Dat vraagt een sync-server | Via de OneDrive of Drive van de organisatie |
| AI-hulp (bv. tekst herschrijven) | De inhoud zou naar een externe AI-dienst gaan | Een lokaal model in de browser (WebGPU), of de AI-omgeving binnen de eigen tenant van de organisatie (bv. Azure OpenAI), altijd opt-in |
| Real-time co-editing | Dat vraagt een relay-server | Eerst samenwerken zonder dat iemand tegelijk bewerkt, en een presentatiemodus (§6.4). Pas daarna eventueel een end-to-end versleutelde relay waarbij de server niets kan lezen |
| Wachtwoord vergeten van een versleuteld bestand | Wij hebben de sleutel niet | Duidelijk communiceren; geen herstel mogelijk, en dat is net de bedoeling |

---

## 12. Mogelijke apps in de suite

Ideeën die passen bij hetzelfde patroon (visueel, één taak, gevoelige inhoud):

- **Gezinsplan**: bestaat al.
- **Netwerkkaart / ecogram**: het sociale netwerk rond een jongere of cliënt in kaart brengen.
- **Genogram**: familiestructuur.
- **Signalerings- of crisisplan**: fasen (groen/oranje/rood) met wat helpt en wat niet. Erg gangbaar in de gehandicaptenzorg en de jeugdhulp.
- **Dagplanner met pictogrammen**: visuele dagstructuur voor cliënten met een verstandelijke beperking of autisme, afdrukbaar.
- **Communicatiepaspoort / "Ik-boekje"**: wie ben ik, wat vind ik fijn, hoe communiceer ik.
- **Driekolommenmodel** (zorgen, wat gaat goed, wat moet er gebeuren): gespreksondersteuning bij veiligheidsgesprekken.
- **Overdrachtsfiche**: een gestructureerde overdracht tussen diensten, te exporteren als PDF.

---

## 13. Roadmap

| Fase | Inhoud | Resultaat |
|---|---|---|
| **0. Opruimen** | Punten 1 tot 4 en 6 uit §9 oplossen, CSP-headers, verhuis naar een EU-host, code-editor uit de UI (B-17) | Gezinsplan wordt aantoonbaar privacy-proof |
| **1. Kern uittrekken** | Monorepo, `@binnenzak/core` (envelop, migraties, IndexedDB, crypto), `.gpl` wordt `.binnenzak` met import van oude bestanden | Herbruikbare basis |
| **2. Tweede app + shell** | Bijvoorbeeld de netwerkkaart; launcher-PWA; gedeelde UI | De suite bewijst zichzelf |
| **3. Microsoft 365 + SaaS-basis** | MSAL met SSO, `Files.ReadWrite.AppFolder`; licentie-API (token-endpoint, JWKS, tenant-onboarding), handmatige activatie van abonnementen; IT-handleiding; pilot met één organisatie | Eerste betalende organisatie |
| **3b. Beheerportaal + facturatie** | Seats beheren, app-rollen in Entra, manuele facturen (geen Mollie/Stripe in v1, B-13), audit-log | Organisaties kunnen zelf beheren en betalen |
| **4. Google Workspace** | GIS met `drive.file` en de Picker | Tweede ecosysteem |
| **5. Organisatiemodus** | Zelf hosten (statische zip of container), `config.json` per organisatie, `Sites.Selected` voor teamdossiers | Klaar voor grotere voorzieningen |

---

## 14. Open vragen

De meeste vragen uit vorige versies zijn beantwoord in [`specs/beslissingen.md`](specs/beslissingen.md): het doelpubliek, het verdienmodel, de licentie, de seats, de afdwinging, de versleuteling en de pilotpartner. Nog open:

1. **Prijzen en grenzen van de staffels** (Q-01).
2. **Contactpersonen in de pilot:** de beheerder voor Entra en de DPO (Q-02).
3. **Keuze van de EU-host** (Q-03).
4. **Startsjablonen** en het gebruik van de namen van methodieken (Q-04).
5. **De FSL en vzw's** juridisch laten nakijken (Q-05).
6. **Merk:** domeinen en merkregistratie vastleggen voor de publieke lancering.
7. **Samenwerken:** toets in de pilot wat gebruikers echt bedoelen, voor we laag 3 (real-time) bouwen.

---

## 15. Positionering: wat is onze meerwaarde als iedereen kan vibecoden?

Een eenvoudige app als Gezinsplan kan iemand met een AI-assistent in een namiddag namaken. De code zelf is dus geen verdedigbare troef. Onze meerwaarde zit in wat **rond** de code zit, en daar is een namiddag vibecoden niet genoeg.

### 15.1 Waar de waarde zit

1. **Vertrouwen en goedkeuring.** In een zorgorganisatie beslist niet de begeleider, maar de IT-dienst en de DPO. Wij leveren wat zij nodig hebben: een DPIA-sjabloon, een verwerkersovereenkomst voor de licentiegegevens, een IT-handleiding voor de SSO-koppeling, een CSP die je kan controleren, ondertekende en reproduceerbare builds, en open source code die je kan auditen. Een zelfgebouwde app moet dat traject telkens opnieuw doorlopen. Bij ons gebeurt dat één keer, en daarna mag de hele suite.
2. **Kennis van de sector.** Methodieken als Signs of Safety, het driekolommenmodel, signaleringsplannen en ondersteuningsplannen verwerken we in goede sjablonen, taal en voorbeelden. Dat bouwen we samen met de praktijk op, en niemand vibecodet dat ongezien na.
3. **De suite als geheel.** Eén login, één bestandsformaat, één manier van opslaan en één beheerportaal voor alle apps. Elke nieuwe app wordt meteen goedgekeurd binnen een bestaand kader. Losse zelfgebouwde tools worden een wildgroei die IT net wil vermijden.
4. **Continuïteit.** Migraties van het bestandsformaat, updates van MSAL, Graph en Google, toegankelijkheid (WCAG), veiligheidsupdates en support. Wat iemand ooit zelf bouwde, raakt verweesd zodra die persoon vertrekt.
5. **Integraties die moeilijk correct te krijgen zijn.** SSO met app-rollen, `Sites.Selected`, eTag-conflicten, versleuteling en seat-beheer zonder persoonsgegevens. Hier gaat het bij vibecoding het vaakst mis, en dat zijn net de privacyrisico's.

### 15.2 Het vibecoden omarmen in plaats van bevechten

- **binnenzak-kit:** we stellen `@binnenzak/core`, de connectors, de UI-componenten en de privacy guard open als bouwdoos. Wie zelf een tooltje wil maken, bouwt het binnen ons kader en erft automatisch de veilige opslag, de SSO en de CSP-controle.
- **Certificering:** een app die met de kit gebouwd is en door onze controles in CI raakt (domein-allowlist, geen trackers, toegankelijkheid), kan in de suite van de organisatie worden opgenomen.
- Zo worden vibecoders geen concurrenten, maar bijdragers. Zij brengen ideeën uit de praktijk aan, en de organisatie houdt één beheerd en goedgekeurd platform.

### 15.3 Gevolgen voor de prioriteiten

- Investeer vroeg in de "papieren" kant (DPIA, verwerkersovereenkomst, IT-handleiding) en in een pilot met een herkenbare voorziening. Die referentie is meer waard dan een extra functie.
- Houd de apps bewust klein. De waarde zit in het platform en de sector-inhoud, niet in een rijke feature-set per app.

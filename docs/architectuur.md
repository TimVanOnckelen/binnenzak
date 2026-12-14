# Bijdehand: architectuur voor een suite van privacy-first zorgtools

> Werkdocument, versie 0.1 (december 2026)
> Vertrekpunt: de bestaande app **Gezinsplan**

---

## 1. Visie in één zin

**Kleine, gerichte hulpmiddelen voor zorgverleners in de jeugdhulp en de gehandicaptenzorg. De inhoud blijft altijd bij de zorgverlener: op het eigen toestel of in de eigen cloud van de organisatie, nooit op onze servers.**

We zijn een *gereedschapskist*, geen *archiefkast*. We leveren het gereedschap en de gebruiker brengt zelf de inhoud mee en neemt die ook weer mee.

---

## 2. Naam

### Aanbeveling: **Bijdehand**

- *Bij de hand*: kleine tools die je altijd bij de hand hebt.
- *Bijdehand*: slim en handig, met een knipoog. Dat past bij jongeren en bij het praktische werk van begeleiders.
- Klinkt in Vlaanderen en Nederland vertrouwd, is kort en makkelijk uit te spreken.
- Werkt goed als merk met subnamen: **Bijdehand Gezinsplan**, **Bijdehand Netwerkkaart**, **Bijdehand Dagplanner**, ...
- Tagline: *"Slimme hulpmiddelen. Jouw gegevens blijven bij jou."*

### Alternatieven

| Naam | Sterkte | Zwakte |
|---|---|---|
| **Nulspoor** | Zegt meteen dat we geen gegevens bijhouden ("geen spoor") | Klinkt technisch en wat koel voor de zorg |
| **Zorgwerkbank** | Beeld van gereedschap: je werkt erop en neemt je werk mee | Lang, en minder warm |
| **Handreiking** | Warm, en sluit aan bij hulpverlening | Al een gangbaar woord, moeilijk als merk te beschermen |
| **Kompas** | Richting geven, plannen | Wordt al heel vaak gebruikt in de zorgsector |
| **Lokaal** | Zegt letterlijk waar de data staat | Te generiek, slecht vindbaar |

**Te checken voor de definitieve keuze:** merkregister (BOIP voor de Benelux), domeinen (`bijdehand.be`, `.app`, `.nl`) en bestaande zorgsoftware met een gelijkaardige naam.

---

## 3. Architectuurprincipes

Deze principes zijn de "grondwet" van de suite. Elke nieuwe feature wordt eraan getoetst.

1. **Geen inhoud op onze servers.** Onze infrastructuur levert alleen statische bestanden (HTML/JS/CSS). Er is geen database, geen API voor inhoud en geen gebruikersaccounts bij ons.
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
        Shell["Bijdehand-shell<br/>(launcher, instellingen)"]
        A1["Gezinsplan"]
        A2["Netwerkkaart"]
        A3["Dagplanner"]
        Core["@bijdehand/core<br/>bestandsformaat · opslag · crypto · export"]
        Conn["@bijdehand/connectors<br/>M365 · Google · lokaal bestand"]
        Local[("IndexedDB / OPFS<br/>(optioneel versleuteld)")]
        Shell --- A1 & A2 & A3
        A1 & A2 & A3 --> Core --> Conn
        Core --> Local
    end

    Static["Statische hosting<br/>(Vercel / Cloudflare / eigen server)<br/>alleen code, geen data"]
    M365["Microsoft 365 van de organisatie<br/>OneDrive · SharePoint"]
    GWS["Google Workspace van de organisatie<br/>Drive"]
    File["Bestand op schijf<br/>.bijdehand"]

    Static -. "laadt app-code (1x, daarna offline)" .-> Browser
    Conn <-- "OAuth + Graph API<br/>rechtstreeks vanuit browser" --> M365
    Conn <-- "OAuth + Drive API<br/>rechtstreeks vanuit browser" --> GWS
    Conn <--> File
```

**Het belangrijkste kenmerk:** er loopt geen pijl met inhoud van de browser naar onze hosting. Alle data gaat tussen de browser en opslag die de gebruiker of de organisatie zelf beheert.

---

## 5. Bouwstenen

### 5.1 Monorepo-structuur

```
bijdehand/
├── apps/
│   ├── shell/            # launcher, instellingen, "verbind je opslag"
│   ├── gezinsplan/       # huidige app, gemigreerd
│   ├── netwerkkaart/
│   └── ...
├── packages/
│   ├── core/             # bestandsformaat, schema-migraties, opslag-API, crypto
│   ├── connectors/       # local-file, indexeddb, m365, google
│   ├── ui/               # gedeeld design system (Chakra-thema, componenten)
│   ├── export/           # PDF / PNG / SVG / DOCX-export, client-side
│   └── privacy-guard/    # CSP-config, lint-regels, runtime netwerk-check
└── docs/
```

Tooling: pnpm workspaces met Vite. De apps blijven los te bouwen en los te deployen, maar delen de packages.

### 5.2 Het bestandsformaat (`.bijdehand`)

Eén gemeenschappelijke "envelop" voor alle apps. Het huidige `.gpl`-bestand wordt hier de payload van.

```jsonc
{
  "format": "bijdehand",
  "formatVersion": 1,
  "app": "gezinsplan",          // welke app dit opent
  "schemaVersion": 3,            // versie van de payload, met migraties in core
  "createdAt": "2026-12-14T10:00:00Z",
  "updatedAt": "2026-12-14T11:30:00Z",
  "encryption": null,            // of { "alg": "AES-GCM", "kdf": "PBKDF2", ... }
  "payload": { /* app-specifieke inhoud, bv. FamilyPlan */ }
}
```

- **Migraties:** elke app levert `migrate(fromVersion, payload)`. Oude bestanden blijven dus altijd te openen.
- **Optionele versleuteling met een wachtwoordzin** (WebCrypto, AES-GCM). Nuttig voor bestanden op een USB-stick of in een mailbijlage. Wij kennen het wachtwoord niet en kunnen het dus ook niet herstellen. Dat moet duidelijk in de UI staan.
- **Afbeeldingen ingebed** als data-URL, niet als externe link (zie §8).

### 5.3 Opslag-API (connectors)

Elke app praat met één interface en weet niet waar de data echt staat:

```ts
interface StorageConnector {
  id: 'local' | 'file' | 'm365' | 'google';
  list(app: string): Promise<DocumentRef[]>;
  open(ref: DocumentRef): Promise<BijdehandFile>;
  save(doc: BijdehandFile, ref?: DocumentRef): Promise<DocumentRef>;
  remove?(ref: DocumentRef): Promise<void>;
}
```

| Connector | Waar staat de data | Gebruik |
|---|---|---|
| `local` | IndexedDB in de browser | Standaard, werkt meteen, ook offline |
| `file` | Bestand op schijf (File System Access API, met download/upload als fallback) | Delen, archiveren, overdracht |
| `m365` | OneDrive of SharePoint-bibliotheek van de organisatie | Organisaties met Microsoft 365 |
| `google` | Google Drive van de organisatie | Organisaties met Google Workspace |

### 5.4 Shell en PWA

- **Launcher** met tegels per app, een overzicht van "recente documenten" (alleen verwijzingen, lokaal bewaard) en een keuze voor de standaardopslag.
- **Service worker** cachet alle app-code, zodat alles offline werkt.
- **Hosting op één origin met paden** (`app.bijdehand.be/gezinsplan`). Zo delen alle apps één login en één lokale opslag. De IndexedDB krijgt per app een eigen namespace.

---

## 6. Integratie met Microsoft 365 en Google

### 6.1 Uitgangspunt: browser praat rechtstreeks met de cloud

Er is **geen backend die tokens of bestanden doorgeeft.** De browser doet de OAuth-login (Authorization Code + PKCE, de standaard voor single-page apps) en roept de API van Microsoft of Google zelf aan. Tokens blijven in het geheugen of in sessionStorage van de browser.

```mermaid
sequenceDiagram
    participant U as Zorgverlener (browser)
    participant IdP as Microsoft Entra ID / Google
    participant API as Graph API / Drive API
    participant H as Bijdehand-hosting
    H-->>U: statische app-code (geen data)
    U->>IdP: login (OAuth 2.0 + PKCE)
    IdP-->>U: access token (blijft in browser)
    U->>API: bestand lezen/schrijven met token
    API-->>U: inhoud
    Note over H: Bijdehand ziet geen token<br/>en geen inhoud
```

### 6.2 Microsoft 365

- **App-registratie** in Entra ID: multi-tenant, type "Single-page application", via MSAL.js.
- **Minimale rechten (scopes):**
  - `Files.ReadWrite.AppFolder`: alleen een eigen map *Apps/Bijdehand* in de OneDrive van de gebruiker. Dat is de beste keuze om mee te starten.
  - Later, voor gedeelde teamdossiers: `Sites.Selected`, waarmee de beheerder per SharePoint-site toegang geeft. Vermijd brede scopes zoals `Files.ReadWrite.All`.
- **Admin consent:** veel zorgorganisaties staan alleen apps toe die een beheerder goedkeurt. Zorg voor een korte "IT-handleiding" met de scopes, de redirect-URI's en een verklaring dat er geen data naar ons gaat.
- **Organisaties die zelf hosten** kunnen hun eigen app-registratie gebruiken (client-id via `config.json`). Dan staat er van ons niets meer tussen.

### 6.3 Google Workspace

- **Google Identity Services** (token model) met de **`drive.file`**-scope: de app ziet alleen bestanden die ze zelf maakte of die de gebruiker opende via de Google Picker.
- Voordeel: `drive.file` is geen "restricted" scope, dus er is geen dure security-audit van Google nodig.
- Nadeel: in de browser krijg je geen refresh token, dus ongeveer elk uur stil of met één klik opnieuw aanmelden. Voor dit gebruik is dat aanvaardbaar.

### 6.4 Wat met samenwerken?

Wil je met twee begeleiders aan hetzelfde plan werken, dan gebeurt dat via **gedeelde bestanden in de cloud van de organisatie** (SharePoint of een gedeelde Drive), met eenvoudige versie-detectie (eTag) en een melding "dit bestand werd intussen gewijzigd". Real-time samenwerken vraagt een relay-server en valt daarom bewust buiten scope.

---

## 7. Privacy afdwingen: de "privacy guard"

Dit maakt het verschil tussen *"wij beloven het"* en *"je kan het zelf controleren"*.

1. **Strikte Content Security Policy** in de hosting-headers:
   ```
   default-src 'self';
   connect-src 'self' https://graph.microsoft.com https://login.microsoftonline.com
               https://www.googleapis.com https://oauth2.googleapis.com;
   img-src 'self' data: blob:;
   font-src 'self';
   script-src 'self' https://accounts.google.com;
   frame-src https://login.microsoftonline.com https://accounts.google.com https://docs.google.com;
   ```
   De browser blokkeert zo elke poging om data naar een ander adres te sturen, ook bij een bug of een gecompromitteerde dependency.
2. **Geen trackers, geen analytics met inhoud.** Hooguit tellen we anonieme paginabezoeken zonder cookies, of we laten het helemaal weg.
3. **Open source** (bv. EUPL-1.2 of AGPL), zodat een DPO of IT-afdeling de code kan nakijken.
4. **Reproduceerbare, ondertekende releases** met vastgezette dependencies (`npm ci`, lockfile) en automatische dependency-audits in CI.
5. **Een "Privacy"-scherm in de app** dat live toont waar de data staat en met welke diensten de app verbonden is.
6. **Lint-regel en CI-check:** een build faalt als er een nieuw extern domein in de code opduikt dat niet op de allowlist staat.

---

## 8. Concrete aandachtspunten in Gezinsplan vandaag

Uit een korte review van de huidige code:

| # | Bevinding | Waarom het telt | Voorstel |
|---|---|---|---|
| 1 | De SVG-export laadt het lettertype via `fonts.googleapis.com` (`MindmapVisualization.tsx`) | Wie de SVG opent, maakt contact met Google, en daarmee lekt het IP-adres | Lettertype zelf hosten en in de SVG inbedden |
| 2 | De DSL staat afbeeldingen via externe URL toe (`![alt](https://...)`) | Het laden van die afbeelding verraadt aan een derde partij dat het plan geopend wordt | Afbeeldingen bij invoer omzetten naar een data-URL; externe URL's blokkeren via CSP |
| 3 | Het plan staat onversleuteld in `localStorage` | Op een gedeelde pc (bureau, leefgroep) kan de volgende gebruiker het zien | Naar IndexedDB verhuizen, met een optie "versleuteld lokaal bewaren" en een "sessiemodus" die alles wist bij afsluiten |
| 4 | Geen CSP of security-headers in de Vercel-config | Er is geen technische garantie dat data niet weglekt | `vercel.json` met de headers uit §7 |
| 5 | De QR-code bevat vrije tekst of een URL | Prima, maar gebruikers kunnen er persoonsgegevens in zetten | Korte hint in de UI |
| 6 | CI draait op Node 18 (end-of-life) | Onderhoud en security | Naar Node 22 LTS |

---

## 9. Juridisch kader (AVG/GDPR): wat deze architectuur oplevert

- Jeugdhulp- en zorggegevens zijn vaak **bijzondere categorieën van persoonsgegevens** (art. 9 AVG, gezondheid) en gaan vaak over **minderjarigen**. Dat is het zwaarste regime.
- Omdat Bijdehand **de inhoud niet verwerkt** (er gebeurt geen opslag, doorgifte of inzage aan onze kant), zijn we voor die inhoud **geen verwerker** in de zin van de AVG. Er is dan geen verwerkersovereenkomst nodig voor de inhoud. Dat is een enorme drempelverlaging voor organisaties.
- **Wees wel precies in wat je belooft:** de hosting ziet IP-adressen in de toegangslogs, en ook dat zijn persoonsgegevens. Zeg dus *"wij verwerken geen inhoud of dossiergegevens"*, niet *"wij verwerken niets"*. Kies een hosting in de EU of met beperkte logretentie.
- Bij M365- of Google-opslag valt de data onder de **bestaande overeenkomsten van de organisatie** met Microsoft of Google. Bijdehand voegt geen nieuwe partij toe.
- **Lever een DPIA-bouwsteen mee:** één pagina die een organisatie kan overnemen in haar eigen DPIA (dataflows, scopes, wat er niet gebeurt).

---

## 10. Wat bewust *niet* kan, en het alternatief

| Wens | Waarom niet in de basis | Alternatief binnen de principes |
|---|---|---|
| Account bij Bijdehand | Dat vraagt een server met gebruikersdata | Aanmelden met het eigen M365- of Google-account; de identiteit blijft bij de organisatie |
| Synchronisatie tussen toestellen | Dat vraagt een sync-server | Via de OneDrive of Drive van de organisatie |
| AI-hulp (bv. tekst herschrijven) | De inhoud zou naar een externe AI-dienst gaan | Een lokaal model in de browser (WebGPU), of de AI-omgeving binnen de eigen tenant van de organisatie (bv. Azure OpenAI), altijd opt-in |
| Real-time co-editing | Dat vraagt een relay-server | Eventueel later: end-to-end versleutelde relay waarbij de server niets kan lezen. Pas overwegen als de vraag er echt is |
| Wachtwoord vergeten van een versleuteld bestand | Wij hebben de sleutel niet | Duidelijk communiceren; geen herstel mogelijk, en dat is net de bedoeling |

---

## 11. Mogelijke apps in de suite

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

## 12. Roadmap

| Fase | Inhoud | Resultaat |
|---|---|---|
| **0. Opruimen** | Punten 1 tot 4 en 6 uit §8 oplossen, `vercel.json` met CSP | Gezinsplan wordt aantoonbaar privacy-proof |
| **1. Kern uittrekken** | Monorepo, `@bijdehand/core` (envelop, migraties, IndexedDB, crypto), `.gpl` wordt `.bijdehand` met import van oude bestanden | Herbruikbare basis |
| **2. Tweede app + shell** | Bijvoorbeeld de netwerkkaart; launcher-PWA; gedeelde UI | De suite bewijst zichzelf |
| **3. Microsoft 365** | MSAL, `Files.ReadWrite.AppFolder`, IT-handleiding, pilot met één organisatie | Eerste organisatie-integratie |
| **4. Google Workspace** | GIS met `drive.file` en de Picker | Tweede ecosysteem |
| **5. Organisatiemodus** | Zelf hosten (statische zip of container), `config.json` per organisatie, `Sites.Selected` voor teamdossiers | Klaar voor grotere voorzieningen |

---

## 13. Open vragen

1. **Doelpubliek:** eerst individuele begeleiders (gratis, laagdrempelig) of meteen organisaties (IT en DPO overtuigen)? Dat bepaalt of M365 vroeg of laat in de roadmap komt.
2. **Licentie en verdienmodel:** volledig open source? Betaalde ondersteuning of hosting voor organisaties? Dat heeft invloed op de keuze tussen EUPL en AGPL.
3. **Merk:** Bijdehand of een alternatief? Domeinen en merkregistratie vastleggen voor je publiek lanceert.
4. **Versleuteling standaard aan of uit** voor lokale opslag? Veiliger, maar met het risico dat iemand de wachtwoordzin vergeet.
5. **Sector-afstemming:** is er interesse bij een koepel of een voorziening (bv. in jeugdhulp of VAPH-context) om als pilotpartner mee te denken?

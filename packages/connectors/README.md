# @binnenzak/connectors

De opslag-API van binnenzak ([ADR-0002](../../docs/adr/0002-browser-praat-rechtstreeks-met-cloud-via-connectors.md), architectuur §5.3). Apps kennen alleen de interface `StorageConnector`; waar de data echt staat, beslist de connector.

| Bestand | Wat |
|---|---|
| `src/types.ts` | `StorageConnector`, `DocumentRef`, `Capabilities`, `SaveOptions`, en `LocalStore` voor de lokale opslag van een app |
| `src/errors.ts` | `ConflictError`, `NotFoundError`, `PermissionError`, `AbortError`, `NotSupportedError`, `StorageError` |
| `src/indexeddb.ts` | `createIndexedDbConnector({ app })`: database `binnenzak-<app>` met de stores `documents`, `backups` en `meta` |
| `src/file.ts` | `createFileConnector()`: File System Access API (Chrome, Edge), met `<input type=file>` en `<a download>` als terugval (Safari, iOS, Firefox) |
| `src/memory.ts` | `createMemoryConnector()`: in het geheugen, voor tests en later de gedeelde modus (#13) |
| `src/appStorage.ts` | `appDatabases(app)`: de databases van een app (document, sleutels, recente lijst), voor de cookieverklaring. Weigert een app die niet in `STORAGE_APP_IDS` (core) staat. Wissen gebruikt `ORIGIN_DATABASES` uit core (#172) |
| `src/appKeyring.ts` | `createAppKeyring({ app, log })`: de versleutelde opslag van een app en haar sleutels, met passkey aan, uit en ontgrendelen. De naam van de passkey volgt uit de app-ID (`passkeyUserName(app)`, "<App> op dit toestel"); een eigen naam wordt geweigerd (ADR-0004). Lui: aanmaken opent niets. De app houdt de singleton (#172) |
| `src/fileLink.ts` | `FileLink`, `activeLink` en `classifyFileError` (een vaste code per fout, de app kiest de tekst) (#172) |
| `src/documentPersistence.ts` | `createDocumentPersistence({ store, recordName, log })`: één document bewaren met etag, `current`, `encryptedOrigin` (fail-closed), één bewerking tegelijk, stoppen bij een conflict, en wissen (#172) |
| `src/contract.ts` | De contractsuite die tegen elke connector draait. **Alleen voor tests** (ESLint) |

Later: `onedrive`, `sharepoint` (#21, #22) en `google` (#23).

## Regels

- **Tekst in, tekst uit.** Een connector bewaart de `.binnenzak`-envelop als tekst en interpreteert die nooit. Parsen en valideren gebeuren in `@binnenzak/core` en in de app.
- **`save` zonder `ifMatch` maakt alleen aan.** Overschrijven vraagt de etag van de laatste `open` of `save`; een verouderde etag geeft `ConflictError`. Geen jokerteken.
- **Geen inhoud in fouten.** Elke fout heeft een vaste code en boodschap; een fout van de browser gaat door met alleen haar naam. Nooit een bestandsnaam of inhoud in een log (ADR-0001).
- **Geen netwerk.** De connectors in dit pakket blijven lokaal. Een cloudconnector komt er pas met een eigen issue, de domeinen uit ADR-0002 en een check tegen het leveranciersregister (ADR-0010). Sinds #172 weigeren de privacy-guard (controle `netwerkcode`) en ESLint netwerkcode in `src/`; een cloudconnector krijgt daar een uitzondering voor dat ene bestand, met een eigen review.
- **Logging** van `appKeyring` en `documentPersistence` gaat via een geïnjecteerde `log` met alleen een vaste bewerking en een foutcode (`safeErrorName`, of de vaste code van een FormatError of CryptoError), nooit een melding of id (ADR-0001).
- **Geen runtime-dependency.** IndexedDB wordt met een paar regels eigen code aangesproken. `fake-indexeddb` is een devDependency, alleen voor tests (ESLint).
- **Een nieuwe connector** draait `runConnectorContract` (en, als het een lokale opslag is, `runLocalStoreContract`) in zijn eigen testbestand.

## Restrisico's

- IndexedDB-records zijn onversleuteld tot #12 (ADR-0004).
- Het wissen kent de databases van elke app via `ORIGIN_DATABASES` in `@binnenzak/core`. Een app die opslag gebruikt zonder in `STORAGE_APP_IDS` te staan, wordt in een browser zonder `indexedDB.databases()` niet door de andere apps gewist; `appDatabases(app)` weigert zo'n app, maar `createIndexedDbConnector` controleert dat niet.
- Bij het native bestandspad zit er tussen de etag-controle en het schrijven een klein venster: de File System Access API kent geen atomische compare-and-swap. De etag (`lastModified:size`) mist een wijziging van dezelfde grootte binnen de tijdsresolutie van het bestandssysteem.
- Wissen (`clear`) haalt de records uit IndexedDB; of de browser de bytes meteen van de schijf verwijdert, bepaalt de browser.

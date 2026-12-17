# @binnenzak/core

Gedeelde bouwstenen voor de binnenzak-apps: het bestandsformaat `.binnenzak` (#10), de toestelmodus (#13) en de recente verwijzingen (#103).

- `src/envelope.ts`: de envelop lezen, valideren en schrijven, de begrensde `history`, sjablonen en de foutcodes;
- `src/migrate.ts`: de migratierunner;
- `src/devicePolicy.ts`: de toestelmodus `personal` of `shared` (ADR-0007, B-01). `parseDeviceConfig` leest een `config.json` streng (een onbekend veld is een fout), `resolveDevicePolicy` combineert de bronnen, en `shared` wint altijd;
- `src/idleTimer.ts`: de inactiviteitstimer van de modus `shared`, met een deadline en een waarschuwing vooraf, en met een geïnjecteerde klok;
- `src/wipe.ts`: `wipeOrigin` wist IndexedDB, `localStorage`, `sessionStorage` en Cache Storage zonder iets te lezen. De browser-API's worden geïnjecteerd, en de log bevat alleen stap- en foutnamen;
- `src/recent.ts`: de recente verwijzingen voor het startscherm (#103, spec [`startscherm.md`](../../docs/specs/startscherm.md), ADR-0015, B-30). Ze staan in een eigen IndexedDB-database `binnenzak-recent` (`RECENT_DATABASE`, store `refs`, index `app`), hoogstens 10 per app. Een record bevat alleen `id`, `v`, `app`, `kind`, `key` (een UUID) en `at`: geen titel, geen bestandsnaam, geen inhoud, en dus ook geen versleuteling nodig. In de modus `shared` opent de module IndexedDB nooit. De app zet `RECENT_DATABASE` in haar `knownDatabases` voor `wipeOrigin` (#104);
- `src/storage.ts`, `src/sessionFlag.ts`, `src/deviceSession.ts` en `src/recentLast.ts` (#172, verhuisd uit Gezinsplan): Web Storage zonder verrassingen (`NO_STORAGE` bewaart niets), een vlag in `sessionStorage` met altijd de waarde `1`, het einde van een sessie in `shared` (`endSharedSession`, `escalateToShared`, `browserWipeDeps({ knownDatabases })`, de URL van het eindscherm), en "Verder met je laatste plan" (`findLastPlan`). Geen databasenaam van een app: die geeft de app mee;
- `src/originDatabases.ts` (review #172, ADR-0007, B-58): `ORIGIN_DATABASES`, de databases van elke app op de origin (`STORAGE_APP_IDS`) en de recente lijst. De shell en elke app geven die lijst mee als `knownDatabases`, zodat een browser zonder `indexedDB.databases()` ook de opslag van de andere apps wist. Een nieuwe app met opslag voegt haar ID toe;
- `schema/`: de JSON Schema's (dialect 2020-12);
- `fixtures/`: voorbeeldbestanden per versie, met **alleen fictieve gegevens**.

De spec staat in [`docs/specs/bestandsformaat.md`](../../docs/specs/bestandsformaat.md), de beslissing in [ADR-0003](../../docs/adr/0003-bestandsformaat-binnenzak-envelop.md).

Sinds #9 een echt workspace-pakket (`@binnenzak/core`): de apps importeren het via `node_modules`, zonder alias. De testkit (`src/testkit.ts`) zit bewust niet in de publieke export, omdat die Ajv laadt.

Sinds #11 heeft het pakket een eigen typecheck (`tsconfig.json`, script `build`), zodat `npm run build` in CI het controleert los van wat een app importeert.

## Licentie

- De JSON Schema's in `schema/` en de spec vallen onder **CC BY 4.0** (ADR-0003 punt 8, B-21), zodat iedereen een lezer of export kan bouwen.
- De code valt onder de licentie van de repository (ADR-0009).

## Regels

- Geen DOM, geen opslag, geen netwerk in `src/`: alles is puur en testbaar. `wipe.ts` raakt de opslag alleen via wat de app injecteert. Uitzonderingen: `recent.ts` gebruikt IndexedDB (standaard `globalThis.indexedDB`, injecteerbaar voor tests), en `storage.ts`, `sessionFlag.ts` en `deviceSession.ts` (#172) gebruiken `localStorage`, `sessionStorage` en `location` van de browser, met injecteerbare standaarden. Nooit het netwerk: de privacy-guard (controle `netwerkcode`) en ESLint bewaken dat.
- `src/testkit.ts` heeft sinds #172 `watchIndexedDb()` en `expectNothingStored()`: elke verhuisde module bewijst daarmee dat de modus `shared` niets bewaart. `src/crypto/passkey.testkit.ts` heeft `inPageRealm()`: zonder die omzetting opent in jsdom elke passkey (zie de restrisico's van #172).
- Ajv draait alleen in tests (`src/testkit.ts`). De app valideert met de handgeschreven spiegel van het schema, omdat Ajv `new Function` gebruikt en de CSP geen `unsafe-eval` toelaat. ESLint bewaakt dat.
- Een nieuwe `schemaVersion` of `formatVersion` krijgt fixtures en tests, voor altijd (ADR-0003, Gevolgen).

# @binnenzak/core

Gedeelde bouwstenen voor de binnenzak-apps. Voorlopig alleen het bestandsformaat `.binnenzak` (#10):

- `src/envelope.ts`: de envelop lezen, valideren en schrijven, de begrensde `history`, sjablonen en de foutcodes;
- `src/migrate.ts`: de migratierunner;
- `schema/`: de JSON Schema's (dialect 2020-12);
- `fixtures/`: voorbeeldbestanden per versie, met **alleen fictieve gegevens**.

De spec staat in [`docs/specs/bestandsformaat.md`](../../docs/specs/bestandsformaat.md), de beslissing in [ADR-0003](../../docs/adr/0003-bestandsformaat-binnenzak-envelop.md).

Sinds #9 een echt workspace-pakket (`@binnenzak/core`): de apps importeren het via `node_modules`, zonder alias. De testkit (`src/testkit.ts`) zit bewust niet in de publieke export, omdat die Ajv laadt.

Sinds #11 heeft het pakket een eigen typecheck (`tsconfig.json`, script `build`), zodat `npm run build` in CI het controleert los van wat een app importeert.

## Licentie

- De JSON Schema's in `schema/` en de spec vallen onder **CC BY 4.0** (ADR-0003 punt 8, B-21), zodat iedereen een lezer of export kan bouwen.
- De code valt onder de licentie van de repository (ADR-0009).

## Regels

- Geen DOM, geen opslag, geen netwerk in `src/`: alles is puur en testbaar.
- Ajv draait alleen in tests (`src/testkit.ts`). De app valideert met de handgeschreven spiegel van het schema, omdat Ajv `new Function` gebruikt en de CSP geen `unsafe-eval` toelaat. ESLint bewaakt dat.
- Een nieuwe `schemaVersion` of `formatVersion` krijgt fixtures en tests, voor altijd (ADR-0003, Gevolgen).

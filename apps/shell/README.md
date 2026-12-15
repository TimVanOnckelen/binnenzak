# @binnenzak/shell

De launcher van binnenzak (architectuur §5.4, spec [`docs/specs/shell.md`](../../docs/specs/shell.md), #106).

## Wat erin zit

- **Tegels** per app uit een vaste registry (`src/apps.ts`, shell.md §5.1). Gezinsplan is een link naar `/gezinsplan/`; een app die nog niet bestaat, is "binnenkort": geen link, geen knop, niet focusbaar, met zichtbare tekst.
- **Recente documenten** (`src/RecentList.tsx`, B-30): alleen de app en het tijdstip uit `createRecentStore`, nooit een titel. Openen zet `sessionStorage.binnenzak_open` en navigeert in hetzelfde tabblad (shell.md §2.3). "Vergeten" en "Lijst wissen". In de modus `shared` is er geen lijst en wordt IndexedDB niet geopend.
- **Instellingen** (`src/Settings.tsx`, shell.md §6) in een native `<dialog>`: thema, standaardopslag (alleen "Op dit toestel" tot #22; uitgeschakeld in `shared`), gebruik (aanmelden "binnenkort" tot #107/#21) en "Alles wissen op dit toestel" via `wipeOrigin`.
- **Toestelmodus** zoals Gezinsplan: `config.json` bij de build (`packages/core/node/buildDeviceConfig.ts`), fail-closed naar `shared`. In `shared` wist de start de origin (zonder `sessionStorage`) en bewaart de shell niets.
- **Tijdens de sessie** (`src/session.ts`): de shell luistert op hetzelfde kanaal als Gezinsplan (`SESSION_CHANNEL` en de parser uit `@binnenzak/core`, `sessionChannel.ts`). `gedeeld` van een ander tabblad in `personal`: meteen `shared` (één modusbron, `createModeSource` in `src/policy.ts`, voor instellingen, recente lijst en overdracht), wissen zonder `sessionStorage`, herladen. `beeindigd` in `shared`: alles wissen, ook `sessionStorage`, herladen. In `shared` loopt de inactiviteitstimer (`watchIdle` uit core, standaard 15 minuten) met een waarschuwing vooraf; elk tabblad apart (B-46).

## Privacy

- Geen netwerkcode: geen `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon` of `import()` van een URL. ESLint (`eslint.config.js`) en `src/geenNetwerk.test.ts` bewaken dat; de CSP (ook als meta-tag in de build) is de echte grens. Alleen `src/session/` (#107) krijgt later een uitzondering.
- Geen nieuwe dependency: alleen `react`, `react-dom`, `@binnenzak/core` en `@binnenzak/ui`. De pictogrammen zijn eigen inline-SVG's.
- De shell opent nooit de database van een app.

## Commando's

- `npm run dev:shell` (root): dev-server.
- `npm run build` (root): bouwt ook de shell naar `apps/shell/dist/`. Tot #108 staat de shell niet in `dist/` en wordt ze niet uitgerold; de link naar `/gezinsplan/` geeft in `vite preview` een 404.
- `npm run e2e:shell` (root): Playwright tegen `vite preview` met de echte headers, op poort 4176 (`personal`) en 4177 (`shared`, met `e2e/fixtures/config.gedeeld.json`). WebKit alleen met `PLAYWRIGHT_WEBKIT=1`.
- `npm run headers:build:shell`: controleert de meta-CSP in `apps/shell/dist/index.html`.

`src/index.ts` blijft de plaats voor `@binnenzak/shell/session` (#107).

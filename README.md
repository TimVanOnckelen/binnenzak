# binnenzak · Gezinsplan

> Deze repo heet **binnenzak**: de suite van kleine, privacy-first tools voor begeleiders in de jeugdhulp en de gehandicaptenzorg. **Gezinsplan** is de eerste app. Live op [app.binnenzak.be](https://app.binnenzak.be). Zie `docs/architectuur.md` en `docs/werkwijze.md`.

Een hulpmiddel voor hulpverleners om samen met een jongere of gezin snel een overzichtelijk plan te maken per levensdomein, en dat af te drukken of als afbeelding te bewaren.

## Privacy als uitgangspunt

Gezinsplan slaat **geen** gegevens op. Alles draait in de browser:

- geen account, geen server-database, geen analytics of tracking, geen externe lettertypen of scripts;
- het plan wordt enkel in de lokale opslag van het toestel bewaard: in IndexedDB (database `binnenzak-gezinsplan`); in `localStorage` staan alleen de pagina-instellingen `gezinsplan_page_size` en `gezinsplan_page_orientation`;
- exporteren (PNG/SVG), afdrukken en bewaren als `.binnenzak`-bestand gebeuren lokaal (oudere `.gpl`-bestanden openen nog);
- via *Bestand › Gegevens van dit toestel wissen* verdwijnt alles.

De privacy- en cookieverklaring staan in de app (`apps/gezinsplan/src/components/InfoDialog.tsx`). Voeg je ooit een externe dienst toe, werk die teksten dan bij. De gegevens van de aanbieder staan in `PUBLISHER` in hetzelfde bestand.

## Werken met de app

- **Overzicht**: het hele plan als één document; klik op tekst om te bewerken, Enter voor een volgend punt.
- **Stap voor stap**: domein per domein, met hulpvragen, en een nakijkstap op het einde.
- Bovenaan kies je **Schrijven** (het plan) of **Bekijken** (het blad dat je afdrukt); je ziet er één tegelijk (B-72). Op het blad schikken de kaarten zich automatisch zonder overlap.
- Ctrl+Z / Ctrl+Shift+Z: ongedaan maken / opnieuw.

## Ontwikkelen

Node 22 (minstens 22.22.2, zie `.nvmrc` en `engines` in `package.json`).

```bash
npm ci
npm run dev
```

```bash
npm run lint
npm test
npm run guard        # privacy-guard op de broncode
npm run build
npm run guard:dist   # privacy-guard op de build
npm run e2e          # Playwright: de app in Chrome met de echte CSP en security-headers
```

CI (`.github/workflows/ci.yml`) draait dit allemaal bij elke PR, plus `npm audit` en een controle dat twee builds van dezelfde commit identiek zijn.

### End-to-end-tests (CSP)

`npm run e2e` bouwt de app, start `vite preview` met de headers uit `hosting/security-headers.json` en draait `apps/gezinsplan/e2e/csp.spec.ts` in Chrome. De tests controleren onder meer dat een request naar een niet-toegelaten domein geblokkeerd wordt en dat exporteren en afdrukken werken met de CSP aan.

Playwright gebruikt de **Chrome die al op je toestel staat** (`channel: 'chrome'`). Installeer met `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci` en voer geen `npx playwright install` uit: dat downloadt browsers van een CDN van Microsoft, een leverancier die niet in het [register](docs/specs/leveranciers.md) staat (ADR-0010).

De dev-server (`npm run dev`) stuurt de headers bewust niet: HMR heeft inline scripts nodig. Test iets met de CSP via `npm run build && npm run preview`.

## Hosting

De app draait op Bunny.net (EU). Elke push op `main` deployt via `.github/workflows/deploy.yml`. De headers (CSP, HSTS en co.) staan in `hosting/security-headers.json` en worden als Edge Rules ingesteld. Setup, Edge Rules, webserverlogs en rollback: [`docs/hosting/bunny.md`](docs/hosting/bunny.md). Een wijziging aan de headers vraagt ook een manuele aanpassing van de Edge Rules; de job `controle-live` meldt het als die afwijken.

De app gebruikt geen inline `<style>` en geen `style`-attributen in HTML, want de CSP (`style-src 'self'`) blokkeert die. Stijlen horen in `apps/gezinsplan/src/app.css` of `apps/gezinsplan/src/index.css`; `style`-props van React mogen wel (die gaan via CSSOM).

## Privacy-guard

`scripts/privacy-guard.mjs` zoekt in `apps/`, `packages/`, `services/`, `docs/*.html` en in de build (`dist/`) naar externe domeinen: absolute URL's (`http`, `https`, `ws`, `wss`, `ftp`) en protocol-relatieve URL's (`//host`, maar ook `///host`, `\\host` en `/\host`, die de browser net zo laadt) in `url()`, `@import`, attributen als `src`, `href` en `srcset`, en aan het begin van elke string (`fetch('//host')`, `import("//host")`, `navigator.sendBeacon('//host')`). Ook een ander schema zonder slashes (`wss:host`) en een numeriek IPv4-adres (`//1572395042`, `//0x5db8d822`) tellen mee. Elk domein dat niet exact op `scripts/privacy-allowlist.json` staat, doet de check falen ([ADR-0001](docs/adr/0001-local-first-geen-inhoud-op-onze-servers.md), architectuur §8.6). Toegestaan zonder allowlist zijn alleen de gereserveerde namen `.example`, `.test`, `.invalid` en `.localhost`. Testbestanden (`*.test.*`) worden niet gescand. In de bronmodus controleert de guard ook dat `packages/core`, `connectors`, `ui` en `export` geen netwerkcode bevatten (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `import()` van een URL of zonder vaste module), op de AST, zodat commentaar geen vals alarm geeft (#172). Uitzonderingen staan per bestand in `NETWERK_UITZONDERINGEN`; vandaag zijn er geen.

De guard is een **vangnet, geen garantie**. Een URL die pas in runtime wordt opgebouwd (`'https://' + host`, `'/' + '/host'`) of gecodeerd in de code staat (`'\x2f\x2fhost'`, tabs of regeleinden midden in de URL, die de browser weglaat), ziet hij niet. De garantie in de browser is de Content-Security-Policy in de hosting-headers ([#2](https://github.com/TimVanOnckelen/binnenzak/issues/2), B-05).

### Een domein toevoegen aan de allowlist

1. Vraag je eerst af of het echt nodig is. Lettertypes, afbeeldingen en scripts horen in de eigen bundel, niet op een CDN.
2. Voeg het domein toe aan `scripts/privacy-allowlist.json`, exact (geen wildcards; elk subdomein apart), met:
   - `soort`: `verbinding` als de app er contact mee maakt, `tekst` als het alleen als tekst voorkomt (een namespace, een link in een foutmelding);
   - `reden`: waarom het er staat.
3. Een `verbinding` moet eerst getoetst zijn in het [leveranciersregister](docs/specs/leveranciers.md) ([ADR-0010](docs/adr/0010-europese-leveranciers.md)) en in de CSP staan. Er mag nooit inhoud van gebruikers naartoe (ADR-0001).
4. Motiveer de toevoeging in de PR. Een mens beslist.

## Release nakijken

Een tag `vX.Y.Z` start `.github/workflows/release.yml`. Die weigert een tag op een commit die niet op `main` staat, controleert dat twee builds identiek zijn, bouwt de app en publiceert bij de GitHub Release:

- `gezinsplan-vX.Y.Z-dist.tar.gz`: de gebouwde app;
- `dist-manifest.sha256`: de SHA-256 van elk bestand in de build;
- `SHA256SUMS`: de SHA-256 van de twee bestanden hierboven. Die staat ook in de release notes.

Nakijken dat je download klopt:

```bash
sha256sum -c SHA256SUMS
```

Zelf bouwen en vergelijken met de release:

```bash
git checkout vX.Y.Z
nvm use                 # Node uit .nvmrc
npm ci
export SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)"
npm run build
(cd dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum) | diff - dist-manifest.sha256
```

Geen verschil betekent dat de uitgeleverde bestanden overeenkomen met de broncode van die tag. Een gehost bestand kan je op dezelfde manier vergelijken met de regel in `dist-manifest.sha256`.

Beperkingen: CI toont alleen aan dat twee builds **op dezelfde runner** identiek zijn. Op een ander besturingssysteem of met een andere patchversie van Node 22 is dat nog niet aangetoond; gebruik bij een verschil de Node-versie die in de release notes staat. De releases zijn nog niet ondertekend.

## Structuur

- `apps/gezinsplan/src/model.ts`: datamodel-hulpfuncties, standaarddomeinen, hulpvragen, voorbeeldplan
- `apps/gezinsplan/src/usePlanStore.ts`: plan-state met geschiedenis (ongedaan maken) en automatisch bewaren
- `apps/gezinsplan/src/components/Views.tsx`: overzicht, stappen, nakijken
- `apps/gezinsplan/src/components/DomainEditor.tsx`, `RichText.tsx`: bewerken van domeinen en punten
- `apps/gezinsplan/src/components/PlanPreview.tsx`: afdrukvoorbeeld, automatische schikking, export
- `apps/gezinsplan/src/types/planDSL.ts`: DSL-parser, alleen om oude plannen als tekstcode (.txt) te importeren via Bestand › Openen; de code-editor is uit de interface

## Monorepo

Het project is een npm-workspaces-monorepo (architectuur §5.1, #9): `apps/` (gezinsplan, shell), `packages/` (core, connectors, ui, license, export, privacy-guard) en `services/` (license-api). Alleen `apps/gezinsplan` en `packages/core` hebben inhoud; de rest is een lege placeholder. `npm run build` en `npm test` draaien vanaf de root voor alle workspaces; de build van Gezinsplan landt in `dist/` in de root. Gedeelde TypeScript-opties staan in `tsconfig.base.json`, de gedeelde lint in `eslint.config.js` en de gedeelde Vitest-opzet in `vitest.config.ts`.

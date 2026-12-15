# ADR-0017: Een service worker met een eigen, smalle CSP (`connect-src 'self'` alleen voor `/sw.js`)

- **Status:** Aanvaard (door de PO op 2026-12-15, comment op PR #127)
- **Datum:** 2026-12-15
- **Beslissers:** Tim (product owner)
- **Gerelateerd:** ADR-0001, ADR-0002 (punt "Wat dit vraagt in de bouw": `connect-src`), ADR-0007; B-01, B-06, B-23; architectuur §5.4 en §8.1; spec [`shell.md`](../specs/shell.md) §7 en §9.6; [#105](https://github.com/TimVanOnckelen/binnenzak/issues/105), [#106](https://github.com/TimVanOnckelen/binnenzak/issues/106)

## Context

Architectuur §5.4 wil een service worker die alle app-code cachet, zodat de suite offline werkt. Vandaag is er geen service worker.

Een service worker krijgt de Content Security Policy van **zijn eigen** HTTP-antwoord (`/sw.js`), niet die van de pagina. Om zijn bestanden te cachen, roept hij `fetch()` of `cache.addAll()` aan op de eigen origin, en dat valt onder `connect-src`. Onze CSP geldt via de Edge Rules van Bunny voor elk antwoord, en `connect-src` bevat **bewust geen `'self'`** (architectuur §8.1: "ook onze eigen host hoort geen inhoud te krijgen"; ADR-0002: `connect-src` beperkt tot Graph, Microsoft-login, de Google-API's en de licentie-API). Met de huidige headers kan een service worker zijn eigen bestanden dus niet ophalen.

Dat moet nog bevestigd worden met een test in Chromium en WebKit (spec `shell.md`, S0). Is het niet zo, dan is deze ADR overbodig.

Krachten:
- Offline werken is nuttig voor begeleiders op verplaatsing, maar het bestaat vandaag niet en niemand rekent erop.
- `connect-src` zonder `'self'` is een belofte aan de DPO: de pagina kan niets naar onze eigen host sturen.
- Eén ontwikkelaar (B-13): geen ingewikkelde constructies.

## Beslissing

Voorstel:

1. We voegen een service worker toe op `/sw.js` (scope `/`), alleen in de modus `personal`, die alleen eigen statische bestanden uit een precache-lijst cachet (spec `shell.md` §7).
2. **Alleen het antwoord op `/sw.js`** krijgt een eigen CSP: `default-src 'none'; connect-src 'self'`, plus de andere security-headers. Via een aparte Edge Rule op dat pad.
3. De CSP van **alle pagina's** blijft ongewijzigd: geen `'self'` in `connect-src`.
4. De worker beantwoordt alleen `GET`-verzoeken naar de eigen origin voor paden uit de precache-lijst. Verzoeken naar andere origins en alle andere verzoeken raakt hij niet aan.

Waarom dit de belofte niet breekt: de pagina, waar de inhoud zit, kan nog altijd niets naar onze host sturen. De worker ziet geen inhoud (hij krijgt geen berichten van de pagina en leest geen opslag behalve zijn eigen cache) en zijn code is één klein, handgeschreven bestand dat de privacy guard nakijkt. Ontbreekt de Edge Rule, dan faalt de worker veilig: geen cache, geen verzoek.

## Overwogen alternatieven

### A. Geen service worker (de stand van vandaag)
- Voordelen: geen wijziging aan de CSP, niets te onderhouden, geen cacheproblemen bij updates.
- Nadelen: geen offline werken, zoals vandaag. Architectuur §5.4 wordt op dit punt niet gehaald.
- Waarom niet (voorlopig): offline is een gevraagde eigenschap. Als de PO het niet nodig vindt voor de pilot, is A de eenvoudigste keuze en vervalt deze ADR.

### B. `'self'` in `connect-src` voor de hele app
- Voordelen: één policy voor alles.
- Nadelen: elke pagina, ook bij een XSS of een kwaadaardige dependency, kan dan naar onze eigen host posten. Dat breekt architectuur §8.1 en de uitleg aan de DPO.
- Waarom niet: te ruim voor wat nodig is.

### C. Workbox of een andere bibliotheek
- Voordelen: beproefde precache- en updatelogica.
- Nadelen: nieuwe dependency; lost het CSP-probleem niet op.
- Waarom niet: een handgeschreven worker van enkele tientallen regels is eenvoudiger te auditen.

### D. Geen CSP-header op `/sw.js`
- Voordelen: werkt zonder nieuwe policy.
- Nadelen: de worker zou naar elk domein mogen verbinden.
- Waarom niet: een smalle policy kost evenveel moeite en is strenger.

## Gevolgen

### Positief
- Offline werken in de modus `personal`, zonder de CSP van de pagina's te verruimen.
- De worker raakt geen verkeer naar Microsoft, Google of de licentie-API.

### Negatief, en wat we aanvaarden
- Een extra Edge Rule op één pad, met de live controle na de deploy erbij.
- Cachegedrag bij updates: een oude versie kan blijven tot alle tabbladen dicht zijn.
- In de modus `shared` geen worker en dus geen offline (ADR-0007 aanvaardt dat al).

### Wat dit vraagt in de bouw
- Test S0 eerst (spec `shell.md` §9.6). Bevestigt die het probleem niet, dan wordt deze ADR verworpen als overbodig.
- `hosting/security-headers.json` met een aparte regel voor `/sw.js`, `docs/hosting/bunny.md` met de Edge Rule, `controle-live` op `/sw.js`.
- `wipeOrigin` heft de registratie op; e2e-tests S1–S5.

## Wanneer herzien?

- Als browsers de CSP van de pagina op de worker toepassen, of als er een directive komt die alleen de worker toestaat de eigen bestanden te cachen.
- Als de pilot toont dat offline werken niet gebruikt wordt (dan alternatief A).

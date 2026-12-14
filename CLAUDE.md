# binnenzak / Gezinsplan: instructies voor Claude

Gezinsplan is de eerste app van **binnenzak**: kleine, privacy-first tools voor begeleiders in de jeugdhulp en de gehandicaptenzorg. Schrijf in het Nederlands (Vlaams), zowel in de UI als in de docs, commits en PR's. Code en identifiers mogen Engels zijn.

## De regel die boven alles gaat

**Inhoud die gebruikers invullen, verlaat de browser nooit richting een server van ons** ([ADR-0001](docs/adr/0001-local-first-geen-inhoud-op-onze-servers.md)). Dat betekent:
- geen analytics, trackers, externe lettertypes, CDN's of externe afbeeldingen;
- netwerkverkeer gaat alleen naar de toegestane domeinen (Microsoft, Google en onze licentie-API), en naar de licentie-API nooit met inhoud;
- logs, foutmeldingen en diagnoserapporten bevatten nooit inhoud, namen of e-mailadressen.

- **elke nieuwe externe dienst of leverancier moet echt Europees zijn** ([ADR-0010](docs/adr/0010-europese-leveranciers.md)) en eerst in het [leveranciersregister](docs/specs/leveranciers.md) staan.

Twijfel je, stop dan en meld het in plaats van een workaround te bouwen.

## Waar staat wat

- Architectuur: `docs/architectuur.md`
- Beslissingen (B-xx): `docs/specs/beslissingen.md`
- ADR's: `docs/adr/`. Een aanvaarde ADR pas je **nooit** aan. Wil je ervan afwijken, schrijf dan een nieuwe ADR met status "Voorgesteld" en laat een mens beslissen.
- Specs: `docs/specs/`
- Werkwijze en agent-tiers: `docs/werkwijze.md`
- Design system: https://claude.ai/artifact/Shu7Y4aSz9Bu3qbLwMc9xV

## Commando's

- Installeren: `npm ci`
- Lint: `npm run lint`
- Build en typecheck: `npm run build`
- Tests: `npm test` (Vitest, zodra die bestaat; tot dan zijn lint en build de minimale controle)

## Definition of Done (elk issue)

1. Alle acceptatiecriteria van het issue zijn afgevinkt, of je legt uit waarom een criterium niet haalbaar is.
2. Lint en build zijn groen. Nieuwe logica heeft tests.
3. Geen nieuwe externe domeinen, geen nieuwe dependency zonder motivatie in de PR.
4. UI: bedienbaar met het toetsenbord, contrast volgens de tokens, teksten via i18n (zodra die bestaat).
5. De PR verwijst naar het issue (`Closes #N`) en naar de geraakte ADR's en beslissingen.
6. De reviews (code, privacy en waar relevant toegankelijkheid) zijn afgehandeld.

## Git

- Eén branch per issue: `issue-<nummer>-<korte-slug>`. Nooit rechtstreeks op `main`.
- Kleine commits, met de boodschap in het Nederlands, in de gebiedende wijs.
- PR's starten als **draft**. Een mens merget, nooit een agent.

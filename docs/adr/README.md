# Architecture Decision Records (ADR's)

Hier leggen we de beslissingen vast die **de architectuur bepalen of moeilijk terug te draaien zijn**, samen met *waarom* we ze namen en welke alternatieven we verwierpen.

- Productkeuzes (prijzen, scope, talen) staan in het [beslissingslog](../specs/beslissingen.md).
- De doorlopende architectuur staat in [architectuur.md](../architectuur.md).

## Afspraken

- **Eén beslissing per ADR**, één à twee pagina's, volgens het [sjabloon](template.md). Het format is gebaseerd op MADR.
- **Een aanvaarde ADR wijzig je niet.** Verandert het inzicht, dan schrijf je een nieuwe ADR die de oude vervangt, en zet je de oude op "Vervangen door ADR-XXXX". Typo's en links mag je wel aanpassen.
- **Een PR die een ADR-beslissing raakt,** vermeldt de ADR in de beschrijving.
- **Nummering:** oplopend, met vier cijfers, en nooit hergebruikt.

## Waarom we dit doen

binnenzak verkoopt vertrouwen. IT-diensten en DPO's willen niet alleen *wat* we doen, maar ook *waarom*. Deze ADR's zijn daarom ook bruikbaar als bijlage bij een DPIA.

## Index

| Nr. | Titel | Status |
|---|---|---|
| [0001](0001-local-first-geen-inhoud-op-onze-servers.md) | Local-first: inhoud komt nooit op onze servers | Aanvaard |
| [0002](0002-browser-praat-rechtstreeks-met-cloud-via-connectors.md) | De browser praat rechtstreeks met de cloud, via connectors | Aanvaard |
| [0003](0003-bestandsformaat-binnenzak-envelop.md) | Bestandsformaat: de `.binnenzak`-envelop | Aanvaard |
| [0004](0004-versleuteling-toestelsleutel-en-passkey.md) | Versleuteling met een toestelsleutel en een passkey, zonder verplichte wachtwoordzin | Aanvaard |
| [0005](0005-licenties-gescheiden-controlevlak-offline-jwt.md) | Licenties: een apart controlevlak, een JWT die offline werkt en zachte afdwinging | Aanvaard |
| [0006](0006-samenwerken-asynchroon-via-organisatiecloud.md) | Samenwerken zonder real-time, via de cloud van de organisatie | Aanvaard |
| [0007](0007-gedeelde-toestellen-door-organisatie-opgelegd.md) | Gedeelde toestellen: de organisatie legt de modus op | Aanvaard |
| [0008](0008-hosting-bij-eu-provider.md) | Hosting bij een EU-provider | Vervangen door 0010 |
| [0009](0009-source-available-onder-fsl.md) | Source-available onder de Functional Source License | Aanvaard |
| [0010](0010-europese-leveranciers.md) | Europese leveranciers, niet alleen gehost in Europa | Aanvaard |
| [0012](0012-versleuteld-bestand-verbergt-history-comments-lock.md) | Een versleuteld bestand versleutelt ook `history`, `comments` en `lock` | Aanvaard (vult ADR-0003 aan) |
| 0011 | Monorepo, React/Vite en de UI-bibliotheek | Nog te schrijven bij [#9](https://github.com/TimVanOnckelen/binnenzak/issues/9) en [#14](https://github.com/TimVanOnckelen/binnenzak/issues/14) |
| [0013](0013-staffelmails-via-aparte-meldingsdienst.md) | Geautomatiseerde staffelmails via een aparte meldingsdienst | Aanvaard (provider open) |
| [0014](0014-publieke-website-aparte-statische-origin.md) | De publieke website binnenzak.be als aparte statische origin | Aanvaard |
| [0015](0015-bestandshandles-recente-documenten.md) | Bestandshandles voor recente documenten bewaren we niet (in v1) | Aanvaard |
| [0016](0016-onbekende-envelopvelden-bij-versleuteld-bestand.md) | Onbekende envelopvelden van een versleuteld bestand zitten in de ciphertext | Aanvaard (vervangt ADR-0012 punt 3 en ADR-0003 punt 5 voor versleutelde bestanden) |
| [0017](0017-service-worker-met-eigen-smalle-csp.md) | Een service worker met een eigen, smalle CSP (`connect-src 'self'` alleen voor `/sw.js`) | Aanvaard |
| [0018](0018-bestandshandle-kort-doorgeven-van-launcher-naar-app.md) | De launcher geeft een geopend bestand eenmalig en kortstondig door aan de juiste app, via IndexedDB | Voorgesteld (wijkt af van ADR-0015) |

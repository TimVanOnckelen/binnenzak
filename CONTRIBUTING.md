# Bijdragen aan binnenzak

## Architectuurbeslissingen

- Beslissingen die de architectuur bepalen of moeilijk terug te draaien zijn, staan als ADR in [`docs/adr/`](docs/adr/README.md).
- Een PR die zo'n beslissing raakt, **vermeldt de ADR** in de beschrijving.
- Wil je een beslissing veranderen, schrijf dan een nieuwe ADR volgens het [sjabloon](docs/adr/template.md). Een aanvaarde ADR pas je niet aan.
- Productkeuzes staan in het [beslissingslog](docs/specs/beslissingen.md).



## De privacyregel

Inhoud die gebruikers invullen, verlaat de browser nooit richting een server van ons ([ADR-0001](docs/adr/0001-local-first-geen-inhoud-op-onze-servers.md)). Elke review stelt de vraag: *verlaat er inhoud de browser, en zo ja, naar wie?*

## Licentie

De code valt onder de Functional Source License ([ADR-0009](docs/adr/0009-source-available-onder-fsl.md)). De keuze tussen DCO en CLA voor bijdragen volgt in issue #8.

# Gezinsplan

Een hulpmiddel voor hulpverleners om samen met een jongere of gezin snel een overzichtelijk plan te maken per levensdomein, en dat af te drukken of als afbeelding te bewaren.

## Privacy als uitgangspunt

Gezinsplan slaat **geen** gegevens op. Alles draait in de browser:

- geen account, geen server-database, geen analytics of tracking, geen externe lettertypen of scripts;
- het plan wordt enkel in de lokale opslag (`localStorage`) van het toestel bewaard: `gezinsplan_autosave`, `gezinsplan_page_size`, `gezinsplan_page_orientation`;
- exporteren (PNG/SVG), afdrukken en bewaren als `.gpl`-bestand gebeuren lokaal;
- via *Bestand › Gegevens van dit toestel wissen* verdwijnt alles.

De privacy- en cookieverklaring staan in de app (`src/components/InfoDialog.tsx`). Voeg je ooit een externe dienst toe, werk die teksten dan bij. De gegevens van de aanbieder staan in `PUBLISHER` in hetzelfde bestand.

## Werken met de app

- **Overzicht**: het hele plan als één document; klik op tekst om te bewerken, Enter voor een volgend punt.
- **Stap voor stap**: domein per domein, met hulpvragen, en een nakijkstap op het einde.
- Rechts staat altijd het afdrukvoorbeeld; de kaarten schikken zich automatisch zonder overlap.
- Ctrl+Z / Ctrl+Shift+Z: ongedaan maken / opnieuw.

## Ontwikkelen

```bash
npm install
npm run dev
```

```bash
npm run build
```

## Structuur

- `src/model.ts`: datamodel-hulpfuncties, standaarddomeinen, hulpvragen, voorbeeldplan
- `src/usePlanStore.ts`: plan-state met geschiedenis (ongedaan maken) en automatisch bewaren
- `src/components/Views.tsx`: overzicht, stappen, nakijken
- `src/components/DomainEditor.tsx`, `RichText.tsx`: bewerken van domeinen en punten
- `src/components/PlanPreview.tsx`: afdrukvoorbeeld, automatische schikking, export
- `src/types/planDSL.ts`: DSL-parser, alleen om oude plannen als tekstcode (.txt) te importeren via Bestand › Openen; de code-editor is uit de interface

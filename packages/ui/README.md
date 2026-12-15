# @binnenzak/ui

Gedeeld design system van binnenzak (#14): tokens (licht en donker), het zelf gehoste lettertype
Atkinson Hyperlegible Next en de componenten `Button`, `AppIcon`, `AppHeader`, `NoticeBar`,
`StorageBadge`, `TextField` en `TierSummaryView` (staffeloverzicht voor de beheerder, #20).

- Importeer `@binnenzak/ui/styles.css` één keer in de app.
- Donker volgt `prefers-color-scheme`; `data-theme="light|dark"` op `<html>` forceert een thema.
- Het lettertype komt uit `@fontsource/atkinson-hyperlegible-next` (OFL-1.1) en wordt bij de build
  gebundeld: geen CDN, geen extern verzoek (ADR-0001).
- `fontEmbedCSS()` geeft het lettertype als data-URL voor de SVG-export (`html-to-image`).
- `tokens.test.ts` bewaakt dat elke tekstkleur in beide thema's minstens 4,5:1 haalt.
- Teksten komen van de app (props); het pakket bevat geen eigen i18n.

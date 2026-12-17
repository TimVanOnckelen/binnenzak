# @binnenzak/richtext

Gedeelde sanitizer en editor-opbouw voor opgemaakte tekst (#200, B-61), verhuisd uit Gezinsplan.
Geen netwerkcode (ADR-0001): bewaakt door ESLint, de privacy-guard en `geenNetwerk.test.ts`.

- `sanitizeHtml(html, profiel)`: DOMPurify, een eigen instantie per profiel.
  - `gezinsplan` (standaard): de volledige opmaakset, ongewijzigd.
  - `beperkt`: p, br, strong, em, ul, li zonder attributen en met één niveau opsomming
    (signaleringsplan §3.3.1). Een geneste lijst wordt platgemaakt.
- `visibleText`, `visibleLength`, `ITEM_VISIBLE_LIMIT`: zichtbare tekst en teller (limiet 300 tekens).
- `richTextExtensions`, `createRichTextEditorProps`, `shrinkNewImages`: de tiptap-opbouw van Gezinsplan.

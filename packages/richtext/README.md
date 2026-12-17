# @binnenzak/richtext

Gedeelde sanitizer en editor-opbouw voor opgemaakte tekst (#200, B-61), verhuisd uit Gezinsplan.
Geen netwerkcode (ADR-0001): bewaakt door ESLint, de privacy-guard en `geenNetwerk.test.ts`.

- `sanitizeHtml(html, profiel)`: DOMPurify, een eigen instantie per profiel.
  - `gezinsplan` (standaard): de volledige opmaakset, ongewijzigd.
  - `beperkt`: p, br, strong, em, ul, li zonder attributen en met één niveau opsomming
    (signaleringsplan §3.3.1). Een geneste lijst wordt platgemaakt.
- `visibleText`, `visibleLength`, `ITEM_VISIBLE_LIMIT`: zichtbare tekst en teller (limiet 300 tekens).
- `richTextExtensions`, `createRichTextEditorProps`, `shrinkNewImages`: de tiptap-opbouw van Gezinsplan.
- `beperkteExtensies`: het tiptap-schema voor het profiel `beperkt`, los van `richTextExtensions`.
  Alleen Document, Paragraph, Text, HardBreak, Bold, Italic, BulletList, ListItem en Undo/Redo.
  Geen Link (dus geen autolink: een getypte URL blijft gewone tekst), Heading, Code, CodeBlock,
  Blockquote, Strike, Image of Table. Verdediging in de diepte voor ADR-0001 en ADR-0003 punt 6.
  Gebruik het samen met `createRichTextEditorProps({ profile: 'beperkt' })`.

## Weergave

De weergave van opgeslagen opgemaakte tekst gaat altijd door `sanitizeHtml(html, 'beperkt')`,
ook als de editor `beperkteExtensies` gebruikt. Het schema beperkt wat de editor maakt; de
sanitizer beschermt wat er daadwerkelijk getoond wordt (import, oudere data, andere bronnen).

## Vereist een DOM

Het pakket vereist een DOM (browser of jsdom): `DOMPurify(window)` draait bij het laden van de
module. Zonder `window` faalt de import. Tests draaien daarom met `environment: 'jsdom'`.

## Editorcomponent

De React-component `RichText.tsx` met de toolbar zit bewust niet in dit pakket maar blijft in
Gezinsplan. De component voor het Signaleringsplan komt in #180 en bouwt op `beperkteExtensies`.

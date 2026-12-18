# Checklist toegankelijkheid en touch (Signaleringsplan, #189)

Norm: WCAG 2.2 AA (B-09). Touch en iPad, ook in Safari zonder File System Access API (B-06). Teksten via `nl-BE.json` (B-07).

Wat CI afdekt:

- axe in licht en donker thema voor startscherm, matrix, menu's, afdrukpaneel, PDF-paneel, presentatie, opmerkingenpaneel, technisch overzicht en importvoorstel (`apps/signaleringsplan/e2e/toegankelijkheid.spec.ts`; matrix op 360 en 1280 px staat in `matrix-editor.spec.ts`).
- Tikdoelen van minstens 44 px op touch (`matrix-editor.spec.ts`).
- Geen overgang of animatie langer dan 200 ms met `prefers-reduced-motion: reduce` (e2e en `toegankelijkheid.test.ts`).
- Geen harde gebruikersgerichte tekst in componenten: lintregel `binnenzak/geen-harde-teksten`, getest in `toegankelijkheid.test.ts`.
- Downloadterugval zonder File System Access API: `gedeeld-toestel.spec.ts` (g).

Wat een mens doorloopt (invullen in de PR; open punten als apart issue):

**Status: nog niet doorlopen.** Deze controles vragen echte apparaten en schermlezers (iPad met Safari, smartphone, NVDA en VoiceOver) en zijn niet door een agent uit te voeren. Vul de kolom Resultaat in met `geslaagd`, `open punt (#issue)` of `niet van toepassing`, met datum, toestel en browser in Opmerking. De PR blijft draft tot alle rijen ingevuld zijn (Definition of Done, punt 1). De Safari-flow mag ook in #190 worden vastgelegd.

| Controle | Resultaat | Opmerking |
| --- | --- | --- |
| Alleen toetsenbord: menu's, matrix, dialogen, presentatie, geen toetsenbordval, zichtbare focus | open | nog te doen door een mens |
| Schermlezer 1 (bv. NVDA + Firefox of Chrome) | open | nog te doen door een mens |
| Schermlezer 2 (VoiceOver op iPad of macOS) | open | nog te doen door een mens |
| Zoom 200 % | open | nog te doen door een mens |
| Zoom 400 % (320 CSS-px breed, geen horizontaal scrollen) | open | nog te doen door een mens |
| Touch op smartphone: tikdoelen, slepen heeft een alternatief (kaartmenu), geen hover-only | open | nog te doen door een mens |
| Touch op iPad in Safari: plan openen (upload), bewaren (download), afdrukken, PDF exporteren | open | nog te doen door een mens |
| Live-regio's: meldingen worden voorgelezen zonder focusverlies | open | nog te doen door een mens |
| Betekenis nooit enkel met kleur (fasen hebben ook een naam) | open | nog te doen door een mens |

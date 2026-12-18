# Checklist toegankelijkheid en touch (Signaleringsplan, #189)

Norm: WCAG 2.2 AA (B-09). Touch en iPad, ook in Safari zonder File System Access API (B-06). Teksten via `nl-BE.json` (B-07).

Wat CI afdekt:

- axe in licht en donker thema voor startscherm, matrix, menu's, afdrukpaneel, PDF-paneel, presentatie, opmerkingenpaneel, technisch overzicht en importvoorstel (`apps/signaleringsplan/e2e/toegankelijkheid.spec.ts`; matrix op 360 en 1280 px staat in `matrix-editor.spec.ts`).
- Tikdoelen van minstens 44 px op touch (`matrix-editor.spec.ts`).
- Geen overgang of animatie langer dan 200 ms met `prefers-reduced-motion: reduce` (e2e en `toegankelijkheid.test.ts`).
- Geen harde gebruikersgerichte tekst in componenten: lintregel `binnenzak/geen-harde-teksten`, getest in `toegankelijkheid.test.ts`.
- Downloadterugval zonder File System Access API: `gedeeld-toestel.spec.ts` (g).

Wat een mens doorloopt (invullen in de PR; open punten als apart issue):

| Controle | Resultaat | Opmerking |
| --- | --- | --- |
| Alleen toetsenbord: menu's, matrix, dialogen, presentatie, geen toetsenbordval, zichtbare focus | | |
| Schermlezer 1 (bv. NVDA + Firefox of Chrome) | | |
| Schermlezer 2 (VoiceOver op iPad of macOS) | | |
| Zoom 200 % | | |
| Zoom 400 % (320 CSS-px breed, geen horizontaal scrollen) | | |
| Touch op smartphone: tikdoelen, slepen heeft een alternatief (kaartmenu), geen hover-only | | |
| Touch op iPad in Safari: plan openen (upload), bewaren (download), afdrukken, PDF exporteren | | |
| Live-regio's: meldingen worden voorgelezen zonder focusverlies | | |
| Betekenis nooit enkel met kleur (fasen hebben ook een naam) | | |

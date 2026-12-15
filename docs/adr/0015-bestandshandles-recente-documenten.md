# ADR-0015: Bestandshandles voor recente documenten bewaren we niet (in v1)

- **Status:** Aanvaard
- **Datum:** 2026-12-15
- **Beslissers:** Tim (product owner), aanvaard op 2026-12-15 met een comment op PR #114
- **Gerelateerd:** ADR-0001, ADR-0004, ADR-0007; B-06, B-22, B-30 (voorstel); spec [`startscherm.md`](../specs/startscherm.md) §7.3; [#103](https://github.com/TimVanOnckelen/binnenzak/issues/103), [#104](https://github.com/TimVanOnckelen/binnenzak/issues/104), [#11](https://github.com/TimVanOnckelen/binnenzak/issues/11), [#12](https://github.com/TimVanOnckelen/binnenzak/issues/12)

## Context

Het startscherm (#103, #104) biedt "Verder met je laatste plan". Issue #103 vroeg om in Chromium daarvoor ook een **bestandshandle** (`FileSystemFileHandle` uit de File System Access API) te bewaren, zodat de app na herladen opnieuw naar hetzelfde bestand kan schrijven, na een nieuwe toestemmingsvraag.

Een handle kan alleen als structured clone in IndexedDB bewaard worden. Hij is niet naar bytes te serialiseren en dus niet met AES-GCM te versleutelen. In de opslag van de browser staat de **bestandsnaam leesbaar** (`handle.name`), en die is vaak de naam van een kind of gezin (B-22).

ADR-0004 (aanvaard) zegt dat de toestelsleutel **alle lokale opslag** versleutelt; `versleuteling.md` §3.5 zegt dat een nieuwe naam met inhoud een aanpassing van die spec vraagt. Een bewaarde handle zou dus een uitzondering op ADR-0004 zijn.

Vandaag werkt de app al op een kopie in IndexedDB, ook als het plan uit een bestand kwam. "Verder" opent die kopie in elke browser. Wat een handle extra geeft, is alleen dat "Bewaren als bestand" na herladen naar hetzelfde bestand kan terugschrijven zonder de bestandskiezer. Op Safari en iOS (B-06) bestaat die mogelijkheid toch niet.

## Beslissing

We bewaren in v1 **geen** bestandshandles, in geen enkele opslag. Een handle blijft, zoals in #11, alleen in het geheugen van het tabblad. De recente verwijzingen bevatten alleen `kind: 'indexeddb'` (spec `startscherm.md` §4). De waarde `kind: 'file'` blijft gereserveerd.

## Overwogen alternatieven

### A. Handles bewaren als gedocumenteerde uitzondering op ADR-0004
- Voordelen: in Chromium terugschrijven naar hetzelfde bestand na herladen, met één toestemmingsklik.
- Nadelen: een leesbare bestandsnaam (vaak een naam van een kind) staat onversleuteld in het profiel, ook in laag 2 (passkey). Het ondergraaft de eenvoudige uitleg aan de DPO ("alles lokaal is versleuteld"). Extra code: `isSameEntry` voor dubbels, permissietoestanden, foutpaden. Alleen in Chromium.
- Waarom niet: weinig winst (de kopie in IndexedDB werkt al overal) tegen een echte uitzondering op een aanvaarde ADR.

### B. Handles bewaren, maar alleen als de gebruiker het aanzet
- Voordelen: wie het wil, krijgt het gemak.
- Nadelen: nog een instelling, met een uitleg die weinig begeleiders kunnen inschatten. Op een toestel dat later gedeeld wordt, blijft de naam staan tot er gewist wordt.
- Waarom niet: zelfde bezwaar als A, en een keuze die we bij de gebruiker leggen terwijl het risico bij de organisatie ligt (zoals ADR-0007).

### C. Een handle in de Origin Private File System (OPFS) in plaats van een bestand van de gebruiker
- Waarom niet: dat is gewoon nog een lokale opslag naast IndexedDB, zonder het voordeel van "het bestand van de gebruiker". Lost niets op.

## Gevolgen

### Positief
- ADR-0004 blijft zonder uitzondering: geen leesbare namen in de lokale opslag van binnenzak.
- Eenvoudiger bouw (B-13): één soort verwijzing, geen permissiepaden.
- Chromium en WebKit gedragen zich hetzelfde bij "Verder".

### Negatief, en wat we aanvaarden
- In Chromium vraagt "Bewaren als bestand" na herladen opnieuw een plaats in de bestandskiezer. Wie op hetzelfde bestand wil blijven werken, kiest het bestaande bestand opnieuw (met de vraag om te overschrijven van het besturingssysteem).

### Wat dit vraagt in de bouw
- Niets extra in #103 en #104. De module weigert elke `kind` behalve `indexeddb`.
- Wordt deze ADR **verworpen** (dus alternatief A of B gekozen), dan volgt de bouw `startscherm.md` §7.3 punten 1–4, en moeten `versleuteling.md` §12 en de DPIA (#32) de leesbare bestandsnaam vermelden.

## Wanneer herzien?

- Als pilotgebruikers aangeven dat het opnieuw kiezen van een bestand na herladen een echte hindernis is.
- Als browsers een handle kunnen bewaren zonder leesbare naam, of als cloudopslag (#21) lokaal werken met bestanden grotendeels vervangt (dan vervalt de vraag).

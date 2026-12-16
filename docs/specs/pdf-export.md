# Spec: PDF-export voor het dossier

- **Status:** Aanvaard. §1 (wie als auteur telt) is bevestigd door de PO op 2026-12-16 (B-57). De rest beschrijft wat [#28](https://github.com/TimVanOnckelen/binnenzak/issues/28) bouwt.
- **Bron van de beslissingen:** [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md); B-02, B-22.

## 1. Wie als auteur telt (B-57)

**Wie als auteur telt: wie het plan bewerkte; opmerkingen tellen niet.**

- Een auteur is een `by` uit een geschiedenisregel "Plan bewerkt". De regels voor opmerkingen (geplaatst, opgelost, heropend, verwijderd) en alle onbekende of samengevatte regels tellen niet mee. Wie alleen een opmerking plaatste, staat dus niet in de PDF.
- De huidige gebruiker telt alleen mee als die het plan bewerkte (dus een regel in de geschiedenis heeft).
- Een waarde die op een e-mailadres lijkt (bevat `@`) wordt geweigerd: ze komt nergens in de PDF, niet in de voettekst en niet in `/Author`.
- Namen staan alleen zichtbaar in de voettekst, niet in de documenteigenschappen (ADR-0003 punt 9, B-22).
- Bij meer dan 4 auteurs toont de voettekst er 4 en "en N anderen".

## 2. Voettekst

Minstens 9 pt, Helvetica; breedtes uit de AFM-tabel (`packages/export/src/helvetica.ts`). Datum, versie en auteurs worden afgebroken en nooit afgekapt; alleen de naam in de kop mag met een beletselteken eindigen (ze staat ook op het blad).

## 3. Meldingen

De export meldt het resultaat in de bestaande live-regio's (WCAG 4.1.3): "De PDF is klaar." (beleefd) of "De PDF kon niet gemaakt worden." (assertief, ook als er niets te exporteren viel). Is de kleinste tekst op het blad kleiner dan 6 pt, dan volgt een waarschuwing vóór de download; de export gaat door.

## 4. Bekende beperkingen

Zie het apart issue over een ingebed lettertype en PDF/UA: tekens buiten WinAnsi (ş, ł, ć, Cyrillisch) worden vervangen door een gelijkende letter, met een melding en met de echte tekst als `/ActualText`.

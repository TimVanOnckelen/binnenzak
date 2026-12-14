# ADR-0003: Bestandsformaat, de `.binnenzak`-envelop

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §5.2 en §6.4; ADR-0001, ADR-0002, ADR-0004, ADR-0006; B-02, B-18; [#10](https://github.com/TimVanOnckelen/gezinsplan/issues/10)

## Context

Omdat er geen database bij ons is (ADR-0001), **is het bestand de database**. Het moet:
- jaren later nog te openen zijn, ook na wijzigingen in de apps;
- zonder ons leesbaar zijn, zodat er geen lock-in is;
- versleuteling ondersteunen (ADR-0004);
- samenwerken zonder server mogelijk maken: conflicten detecteren, samenvoegen, opmerkingen en geschiedenis (ADR-0006);
- voor alle apps van de suite hetzelfde werken;
- als sjabloon kunnen dienen (B-18).

## Beslissing

1. **Eén JSON-bestand (UTF-8) per document**, met een gemeenschappelijke **envelop** rond een app-specifieke **payload**:
   ```jsonc
   {
     "formatVersion": 1,          // versie van de envelop
     "app": "gezinsplan",         // welke app opent dit
     "schemaVersion": 3,          // versie van de payload van die app
     "kind": "document",          // "document" | "template"
     "id": "uuid",
     "createdAt": "ISO-8601", "updatedAt": "ISO-8601",
     "lock": null,                // { by, at, expiresAt }
     "history": [],               // { by, at, summary }
     "comments": [],              // { id, nodeId, by, at, text, resolved }
     "encryption": null,          // of { alg, kdf, params, iv, keyRef }
     "payload": { }               // object, of base64-ciphertext als versleuteld
   }
   ```
2. **Eén extensie voor alle apps: `.binnenzak`.** Het veld `app` bepaalt welke app het bestand opent. MIME-type: `application/vnd.binnenzak+json`.
3. **Stabiele ID's voor elk onderdeel.** Elke sectie, elk item en elke knoop in de payload heeft een `id` (UUID), zodat samenvoegen en opmerkingen per onderdeel werken, ook na verplaatsen of herordenen.
4. **Migraties zijn verplicht.** Elke app levert `migrate(fromVersion, payload)`. Een bestand met een hogere `schemaVersion` dan de app kent, opent alleen-lezen, met een melding.
5. **Vooruit compatibel.** Onbekende velden blijven behouden bij opslaan.
6. **Afbeeldingen ingebed** als data-URL, verkleind tot maximaal 1600 px. Waarschuwing vanaf 5 MB, harde limiet van 10 MB per bestand.
7. **Begrensde geschiedenis.** `history` bevat maximaal 200 regels. Oudere regels worden samengevat tot één regel. De volledige versiegeschiedenis staat in SharePoint of Drive.
8. **De spec is open.** Het JSON Schema en `docs/specs/bestandsformaat.md` vallen onder **CC BY 4.0** (de voorbeeldcode onder MIT), los van de FSL-licentie van de code (ADR-0009). Iedereen kan dus een lezer of export bouwen.
9. **Geen automatische leesbare kopie.** We maken bij opslaan geen PDF of preview naast het bestand. Een PDF is een bewuste export voor het dossier (B-02). Als optie voor de organisatie mag de app een paar **metadatakolommen** in SharePoint invullen (app, titel, laatst gewijzigd), omdat een titel persoonsgegevens kan bevatten.

## Overwogen alternatieven

### A. ZIP-container (JSON en mediabestanden, zoals `.docx`)
- **Voordelen:** kleiner bij veel afbeeldingen, en ruimte voor een voorbeeldafbeelding.
- **Nadelen:** samenvoegen, versleutelen en vergelijken worden complexer, het is moeilijker leesbaar zonder tools, en de bundel wordt groter (een zip-bibliotheek).
- **Waarom niet nu:** de plannen bevatten weinig afbeeldingen. Een latere `formatVersion` mag ZIP worden, met migratie.

### B. Extensie per app (`.gezinsplan`, `.netwerkkaart`)
- **Voordelen:** duidelijker in een map, met een eigen icoon per app.
- **Nadelen:** meer te registreren (PWA-file-handlers, MIME-types), en het staat los van de suitegedachte.
- **Waarom niet:** de launcher kiest de app automatisch op basis van het veld `app`, en de bestandsnaam kan het type vermelden.

### C. Een database-export (SQLite of IndexedDB-dump)
- **Waarom niet:** niet leesbaar, moeilijk samen te voegen en sterk afhankelijk van de implementatie.

### D. Een automatische PDF of preview naast elk bestand
- **Voordelen:** altijd leesbaar zonder de app.
- **Nadelen:** twee gevoelige bestanden in plaats van één, de PDF loopt achter op het bestand, het is traag op een tablet, en SharePoint indexeert een preview in een onbekende extensie toch niet.
- **Waarom niet:** één bron van waarheid is veiliger. Metadatakolommen dekken de vindbaarheid.

## Gevolgen

### Positief
- Gegevens zijn altijd leesbaar, ook als binnenzak verdwijnt. Dat is een sterk argument voor de DPO en tegen lock-in.
- Eén formaat voor alle apps: de launcher, de connectors, de versleuteling en het samenvoegen werken overal hetzelfde.
- Diffbaar en testbaar met gewone JSON-tools.

### Negatief, en wat we aanvaarden
- Ingebedde afbeeldingen maken bestanden groter (base64 voegt +33% toe). Dat begrenzen we met de limieten hierboven.
- Volledig onleesbaar is een bestand alleen als het versleuteld is. Leesbaar in de cloud van de organisatie is een bewuste keuze (ADR-0004).
- Migraties moeten we eeuwig onderhouden. Elke `schemaVersion` krijgt fixtures en tests.

### Wat dit vraagt in de bouw
- Een JSON Schema met fixtures per versie, en tests voor validatie en migratie in CI.
- Een import van oude Gezinsplan-gegevens (`localStorage`, DSL, `.gpl`).
- Een PWA-`file_handlers`-registratie voor `.binnenzak`.

## Wanneer herzien?

Als een app structureel veel media nodig heeft (foto's, audio), wordt dat een nieuwe `formatVersion` met een ZIP-container.

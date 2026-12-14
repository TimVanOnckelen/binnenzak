# ADR-0006: Samenwerken zonder real-time, via de cloud van de organisatie

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §6.4; ADR-0001, ADR-0002, ADR-0003; [#23](https://github.com/TimVanOnckelen/gezinsplan/issues/23), [#24](https://github.com/TimVanOnckelen/gezinsplan/issues/24), [#35](https://github.com/TimVanOnckelen/gezinsplan/issues/35), [#37](https://github.com/TimVanOnckelen/gezinsplan/issues/37), [#38](https://github.com/TimVanOnckelen/gezinsplan/issues/38)

## Context

"Kunnen we hier samen aan werken?" wordt een van de eerste vragen van klanten. Real-time samenwerken, zoals in Google Docs, vraagt normaal een server die alle wijzigingen ziet en doorgeeft. Dat botst met ADR-0001. Achter "samenwerken" zitten echter verschillende noden:
- een overdracht ("mijn collega moet verder kunnen");
- nalezen door een teamleider;
- samen kijken tijdens een overleg of met het gezin;
- echt tegelijk typen.

## Beslissing

We werken in lagen. **In v1 bouwen we alleen laag 1**, laag 2 kort daarna:

1. **Samenwerken zonder real-time, via de cloud van de organisatie.** Het bestand staat in een gedeelde SharePoint-map (later ook een gedeelde Google Drive):
   - conflictdetectie met eTag en `If-Match`;
   - samenvoegen per onderdeel op basis van de stabiele ID's (ADR-0003), automatisch waar de wijzigingen elkaar niet raken, en anders kiest de gebruiker per conflict;
   - optioneel vastzetten met het veld `lock`;
   - opmerkingen en geschiedenis in het bestand.
2. **Presentatiemodus** om samen te *kijken*, via een gedeeld scherm in Teams of op een groot scherm.
3. **Real-time samenwerken** komt er alleen als de pilot aantoont dat het nodig is. Daarvoor komt dan een nieuwe ADR die de opties vergelijkt:
   - een E2E-versleutelde relay (Yjs, sleutel in het fragment van de link);
   - WebRTC;
   - Azure Fluid Relay in de tenant van de organisatie.
4. **Delen met gezinnen** gebeurt via een PDF, of later via een leeslink met de inhoud in het fragment van de link.

## Overwogen alternatieven

### A. Meteen real-time samenwerken met onze eigen relay
- **Voordelen:** dat is wat klanten letterlijk vragen.
- **Nadelen:** een eigen server die (versleuteld) verkeer doorgeeft, metadata, beschikbaarheid, uitleg in de DPIA en complexiteit (CRDT, sleutels delen). Dat is te zwaar voor één ontwikkelaar en voor v1.
- **Waarom niet nu:** we weten nog niet of de nood er echt is.

### B. Office-bestanden gebruiken (Word of Loop) en het samenwerken aan Microsoft overlaten
- **Voordelen:** real-time samenwerken gratis.
- **Nadelen:** we verliezen de structuur (mindmap, sjablonen, samenvoegen), en binnenzak wordt een sjabloonbibliotheek.
- **Waarom niet:** dan verdwijnt onze toegevoegde waarde.

### C. Geen samenwerking, één eigenaar per plan
- **Waarom niet:** overdracht en nalezen zijn dagelijkse praktijk. Zonder ondersteuning krijgen we kopieën met namen als "plan_v2_final".

## Gevolgen

### Positief
- Er gaat niets via onze servers, en het toegangsbeheer zit bij de organisatie.
- Dekt naar verwachting het grootste deel van de nood.
- De versiegeschiedenis van SharePoint komt er gratis bij.

### Negatief, en wat we aanvaarden
- Geen live cursors of tegelijk typen. Wie tegelijk werkt, krijgt een scherm om samen te voegen.
- Het samenvoegen moet heel goed zijn. Een slecht samenvoegscherm voelt als gegevensverlies.
- Het hangt af van `Sites.Selected` en de stappen van de beheerder.

### Wat dit vraagt in de bouw
- Een spec voor het samenvoegen (`docs/specs/samenvoegen.md`) met een vergelijking per onderdeel en uitgebreide tests, inclusief verplaatsen, verwijderen en tegelijk bewerken.
- In de pilot uitdrukkelijk navragen wat begeleiders met "samenwerken" bedoelen.

## Wanneer herzien?

Als de pilot een concrete en frequente nood toont aan tegelijk typen, of als samenvoegconflicten vaak voorkomen. Dan volgt een nieuwe ADR voor laag 3.

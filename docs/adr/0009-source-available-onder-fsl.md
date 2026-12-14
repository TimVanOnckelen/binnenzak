# ADR-0009: Source-available onder de Functional Source License

- **Status:** Aanvaard (juridische check open, Q-05)
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §7.7 en §15; ADR-0003, ADR-0005; B-12; [#8](https://github.com/TimVanOnckelen/gezinsplan/issues/8)

## Context

Twee krachten trekken aan de licentiekeuze:
- **Vertrouwen.** IT en de DPO moeten kunnen controleren dat er geen inhoud wegvloeit. Publieke code is daarvoor het sterkste bewijs.
- **Verdienmodel.** Eén ontwikkelaar die naast een job bouwt, kan het zich niet veroorloven dat een groter bedrijf de volledige suite overneemt en als eigen dienst verkoopt.

Met een volledig open licentie (EUPL of AGPL) mag iedereen een concurrerende dienst draaien. Met gesloten code is er geen controle mogelijk, terwijl dat net ons argument is.

## Beslissing

1. **De code is source-available onder de Functional Source License (FSL-1.1).** Ze wordt na **2 jaar** per release automatisch Apache-2.0 of MIT. Welke van de twee wordt beslist in [#8](https://github.com/TimVanOnckelen/gezinsplan/issues/8).
2. **Toegelaten:** lezen, auditen, intern gebruik (ook door een voorziening of vzw, onder voorbehoud van de juridische check), aanpassen voor eigen gebruik en bijdragen.
3. **Niet toegelaten:** een concurrerend product of een concurrerende dienst aanbieden op basis van de code, binnen die 2 jaar.
4. **Het bestandsformaat is open:** spec en schema vallen onder CC BY 4.0 (ADR-0003), zodat gegevens nooit opgesloten raken.
5. **Bijdragen** gebeuren via een DCO of CLA, te beslissen in [#8](https://github.com/TimVanOnckelen/gezinsplan/issues/8).

## Overwogen alternatieven

### A. EUPL-1.2 of AGPL-3.0 (volledig open source)
- **Voordelen:** het sterkste vertrouwen, OSI-erkend, past bij de overheid, en de AGPL dwingt open hosting af.
- **Nadelen:** iedereen mag een concurrerende dienst draaien. De AGPL schrikt sommige organisaties af.
- **Waarom niet:** te kwetsbaar voor een eenmanszaak in de opstartfase.

### B. BSL 1.1 (Business Source License)
- **Voordelen:** gelijkaardig en bekend.
- **Nadelen:** de parameters zijn vrij te kiezen (de omzettermijn is vaak 4 jaar), dus minder voorspelbaar voor klanten.
- **Waarom niet:** de FSL is eenvoudiger en heeft een kortere, vaste termijn.

### C. PolyForm Noncommercial
- **Waarom niet:** zorgvoorzieningen zijn vaak vzw's, wat verwarring geeft over wat "niet-commercieel" is.

### D. Gesloten broncode, met een audit op aanvraag
- **Waarom niet:** ondermijnt ons belangrijkste argument (aantoonbaar geen datalek).

## Gevolgen

### Positief
- IT en de DPO kunnen alles nakijken, en reproduceerbare builds tonen dat de gehoste versie dezelfde code is.
- Bescherming tegen overname tijdens de opbouwfase, en na 2 jaar wordt de code volledig open.

### Negatief, en wat we aanvaarden
- Het is geen "open source" volgens de OSI-definitie. Sommige communities en overheden hechten daaraan, en we moeten het correct benoemen ("source-available").
- Kwaadwillig gebruik kan je met een licentie niet technisch verhinderen. Dat is een juridische afweging.
- De juridische check voor vzw's en intern gebruik moet afgerond zijn voor de publieke lancering.

### Wat dit vraagt in de bouw
- `LICENSE.md` in elke repo en een vermelding in de README, en de spec van het bestandsformaat apart gelicentieerd.
- Een licentiecheck in CI, zodat dependencies verenigbaar zijn.

## Wanneer herzien?

Als binnenzak financieel stabiel is, of als een overheid of koepel een OSI-licentie als voorwaarde stelt. Dan volgt een nieuwe ADR over een overstap naar EUPL-1.2.

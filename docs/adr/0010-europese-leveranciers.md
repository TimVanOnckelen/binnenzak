# ADR-0010: Europese leveranciers, niet alleen gehost in Europa

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Vervangt:** [ADR-0008](0008-hosting-bij-eu-provider.md) (hosting bij een EU-provider)
- **Gerelateerd:** ADR-0001, ADR-0005; B-05, B-23; [leveranciersregister](../specs/leveranciers.md); [#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2)

## Context

ADR-0008 vroeg een provider "met hoofdzetel en datacenters in de EU". Dat is te zwak geformuleerd. Een leverancier kan een Europese vestiging en Europese datacenters hebben, en toch onder niet-Europese jurisdictie vallen:
- via een moederbedrijf of een controlerende aandeelhouder buiten de EU;
- via een dochter of vestiging buiten de EU die toegang heeft tot de diensten (bv. support of operations);
- via verwerking aan de rand van het netwerk (CDN, edge-functies) op servers buiten de EU;
- via subverwerkers buiten de EU.

Wetgeving zoals de Amerikaanse CLOUD Act kan een leverancier onder Amerikaanse jurisdictie verplichten gegevens af te staan, waar die ook staan. Voor binnenzak gaat het "maar" om metadata en pseudonieme licentiegegevens (ADR-0001, ADR-0005). Toch is "echt Europees" een uitdrukkelijke eis van de product owner, en een argument waarmee we het vertrouwen van DPO's in de zorg winnen.

## Beslissing

**Elke leverancier die klantgegevens, metadata of licentiegegevens verwerkt, of die de code levert die bij de gebruiker draait, moet echt Europees zijn.** Dat toetsen we aan vijf criteria:

| # | Criterium | Toets |
|---|---|---|
| E1 | **Juridische entiteit en hoofdzetel in de EU/EER**, zonder moederbedrijf of controlerende aandeelhouder buiten de EU/EER | Handelsregister, jaarverslag of verklaring |
| E2 | **Geen entiteit buiten de EU/EER met toegang** tot de dienst, de gegevens of de beheeromgeving (ook niet voor support) | Schriftelijke bevestiging van de leverancier |
| E3 | **Verwerking enkel in de EU/EER**, ook bij CDN, edge-functies, logs, back-ups en DNS-antwoorden voor onze diensten | Documentatie en configuratie (bv. routingfilters) |
| E4 | **Subverwerkers** die aan E1–E3 voldoen, of die aantoonbaar geen toegang hebben tot gegevens (bv. de colocatie van versleutelde servers) | De lijst met subverwerkers |
| E5 | **Contract en verwerkersovereenkomst onder het recht van een EU-lidstaat**, met een rechtbank in de EU | Algemene voorwaarden en de verwerkersovereenkomst |

**Regels:**
1. Een nieuwe leverancier komt pas in gebruik na een toets, vastgelegd in het [leveranciersregister](../specs/leveranciers.md).
2. Is een criterium niet aantoonbaar, dan geldt het als **niet voldaan**.
3. **Uitzonderingen** kunnen alleen voor leveranciers die **aantoonbaar geen klantgegevens, metadata van eindgebruikers of licentiegegevens** zien. Ze staan expliciet in het register, met een motivatie en een herzieningsdatum.
4. **De M365- en Google-integratie** valt hier niet onder: dat is de eigen tenant van de klant, op hun keuze en onder hun contract. We benoemen het wel in de DPIA.

**Toepassing op de hosting** (vervangt de keuze in ADR-0008):
- **Voorkeur: Bunny.net** (BunnyWay d.o.o., Slovenië) voor de app, met routingfilters die alleen servers in de EU gebruiken. Dat geldt **op voorwaarde** dat Bunny E2 schriftelijk bevestigt, en bevestigt dat Edge Scripting en Bunny Database (voor de licentie-API) aan E3 voldoen.
- **Terugval: Scaleway** (Frankrijk) voor de app en de licentie-API, als Bunny E2 of E3 niet sluitend kan aantonen.
- **Beslist op 2026-12-14: Bunny.net.** De antwoorden van Bunny op E2 en E3 komen in het register. Bij een negatief antwoord herbekijken we de keuze.

## Overwogen alternatieven

### A. ADR-0008 laten zoals hij is ("hoofdzetel en datacenters in de EU")
- **Waarom niet:** dekt de toegang via een moederbedrijf, een dochter buiten de EU, de edge en subverwerkers niet af.

### B. Alleen leveranciers met een formele soevereiniteitscertificering (bv. SecNumCloud of EUCS-high)
- **Voordelen:** het sterkste en makkelijkst te verdedigen.
- **Nadelen:** het aanbod is beperkt en duurder, vaak voor zwaardere IaaS, en er is weinig keuze in serverless of CDN voor een kleine speler.
- **Waarom niet nu:** buiten verhouding voor statische code en pseudonieme licentiegegevens. Wel een **pluspunt** bij de keuze, en te herzien als grote klanten het eisen.

### C. Alles echt Europees, ook de ontwikkelketen (GitHub, AI-assistent)
- **Voordelen:** geen enkele uitzondering.
- **Nadelen:** verhuizen naar Codeberg of een eigen GitLab, een eigen CI, en geen Claude meer in de werkwijze. Dat is een grote kost voor één ontwikkelaar.
- **Waarom niet nu:** die leveranciers zien geen klantgegevens. We aanvaarden ze als gedocumenteerde uitzondering (regel 3), en herzien dat jaarlijks.

## Gevolgen

### Positief
- Een helder en toetsbaar antwoord aan de DPO, sterker dan "gehost in de EU".
- Het register maakt de keten zichtbaar en controleerbaar, en is bruikbaar als bijlage bij de DPIA.

### Negatief, en wat we aanvaarden
- Minder keuze en mogelijk iets hogere kosten (bij de terugval naar Scaleway ongeveer €10–30 per maand voor de licentie-API).
- Verificatie kost tijd (schriftelijke bevestigingen), en we moeten het register onderhouden.
- **Bewuste uitzonderingen**, zie het register:
  - **GitHub (Microsoft, VS)** voor code, issues en CI. Er staat geen klantdata in de repo, en de issue-formulieren waarschuwen daarvoor. Wel bouwt de CI de code die we uitleveren. Om dat risico te beperken, worden de builds reproduceerbaar en worden de checksums gepubliceerd (issue #6).
  - **Anthropic (VS)** voor de Claude-agents en de code-review. Ze zien alleen code en issues, nooit klantdata (CLAUDE.md).

### Wat dit vraagt in de bouw
- Het leveranciersregister bijhouden. Een PR die een nieuwe externe dienst of een dependency met netwerkverkeer toevoegt, vermeldt de toets.
- De privacy-reviewer controleert nieuwe leveranciers en domeinen aan de hand van het register.
- De routingfilters en de logconfiguratie van de host vastleggen als configuratie in de repo.

## Wanneer herzien?

- Jaarlijks, samen met de uitzonderingen in het register.
- Bij een wijziging van eigendom of overname van een leverancier.
- Als een klant of koepel een formele certificering eist (alternatief B).

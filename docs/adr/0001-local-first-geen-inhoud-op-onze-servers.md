# ADR-0001: Local-first, inhoud komt nooit op onze servers

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim (product owner)
- **Gerelateerd:** architectuur §1, §3, §4 en §10; ADR-0002, ADR-0005

## Context

binnenzak maakt kleine tools voor begeleiders in de jeugdhulp en de gehandicaptenzorg. Wat ze invullen, is van de meest gevoelige soort: gezinssituaties, veiligheidszorgen, gezondheid en beperkingen. Vaak gaat het om minderjarigen, en een deel valt onder de bijzondere categorieën van art. 9 AVG.

Een klassieke SaaS bewaart die gegevens in een eigen database. Dat maakt ons tot verwerker van uiterst gevoelige gegevens, met alles wat daarbij hoort: een zware verwerkersovereenkomst, een DPIA aan de kant van de klant, beveiligingsaudits, meldplicht bij datalekken, aansprakelijkheid, en een aantrekkelijk doelwit voor aanvallers. Voor een kleine speler, gebouwd door één ontwikkelaar, is dat zowel een groot risico als een verkoopsdrempel: elke DPO zal vragen "waar staan onze gegevens?".

Tegelijk hebben voorzieningen al een plek waar gevoelige gegevens mogen staan: hun eigen Microsoft 365- of Google-omgeving, met afspraken, back-ups en toegangsbeheer.

## Beslissing

**De inhoud die gebruikers invullen, komt nooit op een server die wij beheren.** De gegevens staan:
- op het toestel van de gebruiker (IndexedDB of een bestand), of
- in de cloud van de organisatie (OneDrive, SharePoint, Google Drive), rechtstreeks benaderd vanuit de browser.

Onze servers leveren alleen **statische code** en een **licentie-API** die enkel pseudonieme licentiegegevens kent (ADR-0005). Dit principe gaat voor elke functionele wens. Een functie die het zou breken, komt er niet, of alleen in een vorm die het respecteert.

## Overwogen alternatieven

### A. Klassieke SaaS met eigen database (versleuteld at rest)
- **Voordelen:** eenvoudig te bouwen, synchronisatie en samenwerken zijn makkelijk, en support kan meekijken.
- **Nadelen:** we zijn verwerker van gegevens van de bijzondere categorie, krijgen zware compliance en aansprakelijkheid, worden een doelwit, en de goedkeuring door de DPO duurt maanden.
- **Waarom niet:** het is precies het probleem dat we voor de sector willen oplossen.

### B. SaaS met end-to-end-versleuteling (wij bewaren alleen versleutelde gegevens)
- **Voordelen:** synchronisatie en samenwerken worden mogelijk, en we kunnen de inhoud niet lezen.
- **Nadelen:** we bewaren nog steeds (versleutelde) gezondheidsgegevens, met blijvende metadata. Sleutelbeheer en herstel worden complex, en het is moeilijker uit te leggen aan een DPO.
- **Waarom niet:** het levert minder vertrouwen op dan "er staat niets bij ons", tegen een hogere bouwkost. We houden het wel achter de hand voor samenwerken in real-time (ADR-0006).

### C. Installeerbare desktopapp (Electron) zonder cloud
- **Voordelen:** het staat volledig lokaal.
- **Nadelen:** IT moet het uitrollen, er zijn updates per toestel, het werkt niet op iPad of smartphone, en samenwerken via de cloud vraagt toch integratie.
- **Waarom niet:** de drempel is te hoog voor kleine tools, en een PWA geeft hetzelfde resultaat.

## Gevolgen

### Positief
- Onze rol in de AVG is minimaal: we zijn geen verwerker van de inhoud, enkel van de licentiegegevens.
- Het is een sterk verkoopsargument en de kern van ons merk ("wat erin zit is van jou").
- Een lek bij ons kan geen inhoud blootleggen, en onze infrastructuur blijft klein en goedkoop.

### Negatief, en wat we aanvaarden
- Geen synchronisatie of samenwerken via onze infrastructuur. Dat loopt via de cloud van de organisatie (ADR-0002, ADR-0006).
- Support kan niet meekijken in de inhoud. Daarvoor dient het diagnoserapport zonder inhoud (B-16).
- Lokaal werken betekent dat gegevens verloren kunnen gaan bij verlies van het toestel. Daarom is cloudopslag de standaard bij een licentie, en herinnert de gratis versie aan back-ups (B-03).
- Geen analytics op inhoud, en dus minder productinzicht.

### Wat dit vraagt in de bouw
- Een strikte CSP met een allowlist van domeinen, en een privacy-guard die dat in CI controleert ([#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2), [#6](https://github.com/TimVanOnckelen/gezinsplan/issues/6)).
- Geen externe lettertypes, afbeeldingen of trackers ([#3](https://github.com/TimVanOnckelen/gezinsplan/issues/3), [#4](https://github.com/TimVanOnckelen/gezinsplan/issues/4)).
- Elke nieuwe functie krijgt bij de review de vraag: verlaat er inhoud de browser, en zo ja, naar wie?

## Wanneer herzien?

Nooit voor de basisversie. Zakt een kernbehoefte (bv. real-time samenwerken) structureel weg zonder server, dan komt er een nieuwe ADR voor een *uitzondering*, opt-in en met versleuteling, die dit principe niet vervangt.

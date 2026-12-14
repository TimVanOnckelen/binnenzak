# ADR-0008: Hosting bij een EU-provider

- **Status:** Vervangen door [ADR-0010](0010-europese-leveranciers.md): "echt Europees", niet alleen gehost in de EU
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §8; ADR-0001, ADR-0005; B-05; [#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2)

## Context

Gezinsplan draait vandaag op Vercel, een Amerikaans bedrijf. Op onze servers staat geen inhoud (ADR-0001), maar:
- de hosting ziet IP-adressen en tijdstippen van alle gebruikers;
- de licentie-API verwerkt pseudonieme ID's en tenant-ID's;
- DPO's in de zorg vragen steeds vaker naar de Amerikaanse CLOUD Act en de doorgifte buiten de EU, ook bij metadata;
- de hosting levert de code. Wie die controleert, controleert wat er in de browser draait.

## Beslissing

**Zowel de statische apps als de licentie-API draaien bij een provider met hoofdzetel en datacenters in de EU.** Kandidaten zijn Scaleway (FR), OVHcloud (FR) en Bunny.net (SI, CDN en storage). De definitieve keuze volgt na een vergelijking in [#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2): prijs, headers per pad, serverless-functies, logbeleid en eigen domein.

**Eisen:**
- eigen security-headers en CSP;
- een instelbare of korte bewaartermijn voor logs;
- een verwerkersovereenkomst onder EU-recht;
- serverless of managed, met minimaal eigen beheer (B-13).

## Overwogen alternatieven

### A. Op Vercel blijven
- **Voordelen:** werkt al, de developer experience is uitstekend en het is gratis voor kleine volumes.
- **Nadelen:** een Amerikaanse moedermaatschappij (CLOUD Act), een vraagteken voor de DPO, en de EU-regio is geen garantie tegen doorgifte.
- **Waarom niet:** we verkopen vertrouwen, en de drempel bij de DPO kost meer dan het gemak oplevert.

### B. Azure West-Europa
- **Voordelen:** past bij M365-klanten, en is bekend bij IT.
- **Nadelen:** ook een Amerikaans bedrijf, met hetzelfde CLOUD Act-argument, en meer beheer.
- **Waarom niet:** biedt geen winst op het punt dat ertoe doet.

### C. Eigen server (VPS)
- **Waarom niet:** patchen, back-ups en beschikbaarheid zijn te zwaar voor één ontwikkelaar.

### D. Zelf hosten door de organisatie (statische zip of container)
- **Status:** komt er naast onze hosting, als optie voor grote voorzieningen (roadmap fase 5). Vervangt deze beslissing niet.

## Gevolgen

### Positief
- Een duidelijk antwoord aan de DPO: alles onder EU-recht en geen doorgifte.
- Sluit aan bij de waarden van het merk.

### Negatief, en wat we aanvaarden
- Minder comfort dan Vercel: preview-deploys en edge-functies zijn minder vlot. CI moet meer zelf doen.
- Een verhuis vraagt werk, en er is risico op downtime bij het overzetten van het domein.

### Wat dit vraagt in de bouw
- Een deploy via CI naar de gekozen host, de headers in de config van die host, en `vercel.json` verwijderen.
- Het logbeleid documenteren voor de DPIA.

## Wanneer herzien?

Als de gekozen provider niet meer aan de eisen voldoet, of als er een EU-dienst komt die serverless beter ondersteunt.

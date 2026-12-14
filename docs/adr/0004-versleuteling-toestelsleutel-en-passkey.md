# ADR-0004: Versleuteling met een toestelsleutel en een passkey, zonder verplichte wachtwoordzin

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** ADR-0001, ADR-0003, ADR-0007; B-04; [#12](https://github.com/TimVanOnckelen/gezinsplan/issues/12)

## Context

Lokale gegevens (IndexedDB, bestanden op schijf, USB-sticks, mailbijlagen) moeten beschermd zijn. De voor de hand liggende oplossing, een verplichte wachtwoordzin, is **ontoegankelijk**:
- begeleiders moeten nog een wachtwoord onthouden;
- het is lastig voor mensen met dyslexie of een motorische beperking;
- een vergeten wachtwoordzin betekent dat het plan definitief weg is, want wij kunnen niets herstellen.

Tegelijk moet de bescherming echt zijn, en moeten we eerlijk zijn over de grenzen ervan.

## Beslissing

We versleutelen in drie lagen, met AES-GCM 256 via WebCrypto:

1. **Toestelsleutel, standaard en onzichtbaar.** Een niet-exporteerbare `CryptoKey`, aangemaakt bij de eerste start en bewaard in IndexedDB. Ze versleutelt alle lokale opslag, zonder dat de gebruiker iets merkt.
2. **Passkey, optioneel.** Ontgrendelen met Windows Hello, Touch ID of Face ID via de **PRF-extensie van WebAuthn**. Het PRF-resultaat wordt via HKDF een sleutel die de toestelsleutel omhult. Zonder biometrie of pincode op het toestel opent de app de gegevens niet. Waar PRF ontbreekt, valt de app terug op laag 1, met een melding.
3. **Wachtwoordzin, alleen voor losse bestanden.** Bij het exporteren van een bestand dat het toestel verlaat (mail, USB), met Argon2id via WASM (of PBKDF2-SHA256 met ≥ 600.000 iteraties als terugval) en een duidelijke melding dat herstel onmogelijk is.

**In de cloud van de organisatie** (OneDrive, SharePoint) versleutelen we standaard niet extra. Daar gelden de beveiliging, het toegangsbeheer en het herstel van de organisatie zelf. Extra versleuteling met een wachtwoordzin blijft mogelijk.

## Overwogen alternatieven

### A. Altijd een verplichte wachtwoordzin
- **Voordelen:** sterk, en het werkt op elk toestel.
- **Nadelen:** ontoegankelijk, er gaan plannen verloren door vergeten wachtwoorden, en mensen schrijven het op een post-it.
- **Waarom niet:** de bescherming in theorie weegt niet op tegen de schade in de praktijk.

### B. Geen versleuteling lokaal
- **Waarom niet:** een gekopieerde schijf, back-up of profielmap zou leesbare gezinsgegevens bevatten.

### C. Ook in de cloud verplicht versleutelen
- **Voordelen:** Microsoft en Google zien niets.
- **Nadelen:** sleutels delen voor samenwerken, geen herstel, de eDiscovery- en bewaarbeleid van de organisatie werken niet meer, en de organisatie vertrouwt haar eigen tenant al.
- **Waarom niet:** te zware kost voor de bruikbaarheid, voor weinig extra winst binnen de eigen tenant.

### D. Sleutelbeheer bij ons (key escrow)
- **Waarom niet:** dan hebben wij toegang. Strijdig met ADR-0001.

## Gevolgen

### Positief
- Standaard beschermd, zonder drempel.
- Sterk ontgrendelen met wat mensen al gebruiken (Windows Hello, Face ID).
- Wij kunnen nooit iets ontsleutelen.

### Negatief, en wat we aanvaarden
- **De toestelsleutel beschermt tegen kopiëren, niet tegen iemand die in hetzelfde browserprofiel zit.** Voor gedeelde toestellen lossen we dat op met ADR-0007, niet met cryptografie. Dat moet eerlijk in de documentatie staan.
- PRF wordt nog niet overal ondersteund. Er is een terugval, en de toestanden moeten we testen in de browsermatrix.
- Wie de browsergegevens wist, verliest de toestelsleutel en dus de lokale gegevens. Daarom is cloudopslag de standaard bij een licentie, en herinnert de gratis versie aan back-ups (B-03).

### Wat dit vraagt in de bouw
- De spec `docs/specs/versleuteling.md`, nagelezen door iemand met security-ervaring.
- Geen eigen crypto-primitieven: alleen WebCrypto, en een audited Argon2-WASM.
- Tests: onleesbaar zonder sleutel, een fout bij een verkeerde zin, de PRF-terugval.

## Wanneer herzien?

Als PRF breed beschikbaar is op alle ondersteunde platformen, kan laag 2 de standaard worden. Bij een beveiligingsincident of een nieuwe aanbeveling (bv. van het CCB) herzien we de parameters.

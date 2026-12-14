# ADR-0012: Een versleuteld bestand versleutelt ook `history`, `comments` en `lock`

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim (aanvaard op 2026-12-14)
- **Gerelateerd:** ADR-0001, ADR-0003 (wijkt af van de vorm in punt 1), ADR-0004, ADR-0006; B-04; [#10](https://github.com/TimVanOnckelen/binnenzak/issues/10) (PR #72), [#12](https://github.com/TimVanOnckelen/binnenzak/issues/12), [#23](https://github.com/TimVanOnckelen/binnenzak/issues/23), [#24](https://github.com/TimVanOnckelen/binnenzak/issues/24); spec [`versleuteling.md`](../specs/versleuteling.md) §5

## Context

ADR-0003 legt de envelop van een `.binnenzak`-bestand vast. Bij een versleuteld bestand wordt volgens die vorm alleen `payload` een base64-ciphertext. De velden `lock` (`{ by, at, expiresAt }`), `history` (`{ by, at, summary }`) en `comments` (`{ id, nodeId, by, at, text, resolved }`) blijven leesbaar naast de ciphertext.

Die velden bevatten persoonsgegevens:
- `by` is de naam van een begeleider;
- `comments[].text` is vrije tekst over het gezin, net zo gevoelig als de payload zelf;
- `history[].summary` kan inhoud samenvatten, en `nodeId` toont welke onderdelen besproken werden.

Wie een wachtwoordzin kiest voor een bestand dat het toestel verlaat (mail, USB, ADR-0004 laag 3), verwacht dat **niets** leesbaar is zonder de zin. Met de huidige vorm lekt het bestand net de meest gevoelige vrije tekst. Bij #10 (PR #72) werd dit als open punt vastgelegd (spec bestandsformaat §8.7).

Een aanvaarde ADR passen we niet aan. Daarom dit voorstel.

## Beslissing

We stellen voor:

1. **Als `encryption` niet `null` is, versleutelen we een "binnenste" object** in plaats van enkel de payload:
   ```jsonc
   { "payload": { }, "history": [ ], "comments": [ ], "lock": null }
   ```
   De ciphertext daarvan komt als base64 in `payload`. In de leesbare envelop staan dan altijd `"history": []`, `"comments": []` en `"lock": null`.
2. **Leesbaar blijven alleen velden zonder persoonsgegevens:** `formatVersion`, `app`, `schemaVersion`, `kind`, `id`, `createdAt`, `updatedAt` en `encryption`. Die heeft een lezer nodig om te weten welke app het bestand opent, welke migratie nodig is en hoe hij moet ontsleutelen. Ze worden als *associated data* (AAD) aan de ciphertext gebonden, zodat wie ze aanpast, het ontsleutelen doet mislukken.
3. **Onbekende velden op het niveau van de envelop** blijven leesbaar en ongewijzigd (ADR-0003 punt 5). Onze schrijver zet daar nooit persoonsgegevens. Een toekomstig veld met persoonsgegevens hoort in het binnenste object.
4. **Een lock op een versleuteld bestand** is pas zichtbaar na ontsleutelen. Wie de zin niet kent, kan het bestand toch niet bewerken, dus er gaat geen bescherming verloren.
5. **`formatVersion` blijft 1.** Een onversleuteld bestand verandert niet. Een versleuteld bestand kon tot nu geen enkele lezer openen (foutcode `versleuteld`), dus er bestaan geen bestanden in de oude vorm die we moeten blijven lezen.

## Overwogen alternatieven

### A. De vorm van ADR-0003 houden (alleen de payload versleutelen)
- **Voordelen:** geen afwijking van ADR-0003. Een lock en de geschiedenis zijn zichtbaar zonder de zin, wat samenwerken in een gedeelde map iets makkelijker maakt.
- **Nadelen:** namen van begeleiders en de volledige tekst van opmerkingen staan leesbaar in een bestand dat de gebruiker net beveiligd dacht. Dat is misleidend, en voor de DPO niet te verdedigen.
- **Waarom niet:** strijdig met de geest van ADR-0001 en ADR-0004.

### B. Alleen `comments` versleutelen, `history` en `lock` leesbaar
- **Voordelen:** een lock blijft zichtbaar zonder de zin.
- **Nadelen:** de namen in `by` blijven leesbaar, en er komen twee soorten velden in de envelop met verschillende regels.
- **Waarom niet:** complexer, en het lekt nog altijd namen.

### C. De hele envelop versleutelen, met een minimale buitenste header
- **Voordelen:** ook `id`, `createdAt` en `updatedAt` worden verborgen.
- **Nadelen:** een nieuwe `formatVersion`, en de lezer weet zonder ontsleutelen niet meer welke app of migratie nodig is.
- **Waarom niet:** meer werk voor weinig winst: die velden bevatten geen persoonsgegevens.

## Gevolgen

### Positief
- Een bestand met een wachtwoordzin toont zonder de zin geen namen en geen vrije tekst.
- Het vertrouwen in "versleuteld" klopt met wat er echt in het bestand staat.
- Geen nieuwe `formatVersion`. Onversleutelde bestanden veranderen niet.

### Negatief, en wat we aanvaarden
- De vorm in ADR-0003 punt 1 is voor versleutelde bestanden niet meer volledig: daar staat "payload … of base64-ciphertext als versleuteld". De spec `bestandsformaat.md` en het JSON Schema moeten verwijzen naar deze ADR.
- Een lock (#23) op een versleuteld bestand in een gedeelde map is zonder ontsleutelen niet zichtbaar. In de cloud van de organisatie versleutelen we standaard niet (ADR-0004), dus dat is een randgeval.
- `createdAt`, `updatedAt`, `id` en de bestandsnaam blijven zichtbaar. De bestandsnaam kan een voornaam bevatten (spec bestandsformaat §8.8). Dat hoort in de DPIA (#32).

### Wat dit vraagt in de bouw
- `packages/core`: `encryptEnvelope` en `decryptEnvelope` werken op het binnenste object, met AAD (spec versleuteling §5).
- Het JSON Schema van de envelop: als `encryption` niet `null` is, dan `history` leeg, `comments` leeg en `lock` `null`.
- Een fixture van een versleutelde envelop, en een test dat geen enkele markeertekst uit `history`, `comments` of `lock` leesbaar in het bestand staat.
- Een verwijzing naar deze ADR in `docs/specs/bestandsformaat.md` §8.7.

## Wanneer herzien?

Als samenwerken op versleutelde bestanden in een gedeelde map een echte use case wordt (ADR-0006), en een lock zonder ontsleutelen zichtbaar moet zijn. Dan kan een lock zonder naam (`by: null`) leesbaar blijven.

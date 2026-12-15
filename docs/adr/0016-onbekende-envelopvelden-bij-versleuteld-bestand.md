# ADR-0016: Onbekende envelopvelden van een versleuteld bestand zitten in de ciphertext

- **Status:** Aanvaard (door de PO op 2026-12-15, comment op PR #77)
- **Datum:** 2026-12-15
- **Beslissers:** Tim (PO)
- **Gerelateerd:** ADR-0003 (punt 5), ADR-0012 (punt 3), ADR-0001, ADR-0004; B-24; [#12](https://github.com/TimVanOnckelen/binnenzak/issues/12) (PR #77); spec [`versleuteling.md`](../specs/versleuteling.md) §5 en §11 punt 20

## Context

ADR-0003 punt 5 zegt dat onbekende velden van de envelop behouden blijven bij opslaan. ADR-0012 punt 3 zegt dat ze bij een versleuteld bestand **leesbaar en ongewijzigd naast de ciphertext** blijven, en dat onze schrijver daar nooit persoonsgegevens zet.

Bij de bouw van #12 bleken twee problemen:

1. **Schrijven.** Een onbekend veld komt van een ander of nieuwer hulpmiddel. Wij weten niet wat erin staat; het kan een naam of vrije tekst zijn. Wie een wachtwoordzin kiest, verwacht dat niets leesbaar is zonder die zin (de reden voor ADR-0012). Daarom zet `encryptEnvelope` onbekende velden sinds de eerste review van #12 **mee in de ciphertext** (in het binnenste object, als `extra`), en na het ontsleutelen staan ze terug op hun plaats. Dat wijkt al af van de letter van ADR-0012 punt 3.
2. **Lezen.** Een veld naast de ciphertext valt niet onder de AAD (ADR-0012 punt 2 bindt alleen de bekende velden). Iedereen die het bestand in handen heeft, kan er dus ongemerkt een veld bijzetten. `decryptEnvelope` nam zulke velden mee in het geopende plan. Daar zagen ze er even betrouwbaar uit als de rest, en bij het volgende versleutelen gingen ze mee in de ciphertext, waar ze vanaf dan wel geauthenticeerd zijn.

Een aanvaarde ADR passen we niet aan. Daarom dit voorstel.

## Beslissing

We stellen voor, alleen voor bestanden met `encryption` ≠ `null`:

1. **Schrijven:** onbekende velden van de envelop gaan mee in de ciphertext (binnenste object, veld `extra`), nooit leesbaar ernaast. Zo staat in een versleuteld bestand van ons buiten de ciphertext alleen wat ADR-0012 punt 2 noemt.
2. **Lezen:** van de buitenste envelop nemen we alleen de bekende velden over (`ENVELOPE_KEYS`). Onbekende velden naast de ciphertext laten we weg. Onbekende velden uit de ciphertext (`extra`) zetten we terug, zonder ooit een bekend veld of `__proto__` te overschrijven.
3. Onversleutelde bestanden blijven volgen ADR-0003 punt 5: onbekende velden blijven behouden.

## Overwogen alternatieven

### A. ADR-0012 punt 3 letterlijk volgen (leesbaar ernaast, en meenemen bij lezen)
- Voordelen: geen afwijking; een ander hulpmiddel ziet zijn veld zonder de zin.
- Nadelen: een veld met persoonsgegevens van een ander hulpmiddel staat leesbaar in een bestand dat de gebruiker versleuteld denkt. Een ingevoegd veld wordt na het openen behandeld als echt.
- Waarom niet: strijdig met de geest van ADR-0001 en ADR-0012.

### B. Onbekende velden ook onder de AAD brengen
- Voordelen: een ingevoegd veld doet het ontsleutelen falen.
- Nadelen: de AAD moet dan een canonieke JSON-vorm van willekeurige waarden hebben (volgorde van sleutels, getallen, Unicode). Dat is eigen cryptografisch formaatwerk, en elke lezer moet het exact zo doen. Een bestand dat een ander hulpmiddel onschuldig aanvult, wordt onleesbaar.
- Waarom niet: meer risico en meer werk dan het waard is.

### C. Een bestand met onbekende buitenste velden weigeren
- Voordelen: niets valt stil weg.
- Nadelen: een bestand dat een nieuwer hulpmiddel aanvult, opent niet meer, terwijl de inhoud zelf intact en geauthenticeerd is.
- Waarom niet: te streng voor de vooruit-compatibiliteit van ADR-0003.

## Gevolgen

### Positief
- Een versleuteld bestand van ons toont buiten de ciphertext niets wat een ander hulpmiddel erin zette.
- Wat na het openen in het plan staat, komt volledig uit de geauthenticeerde ciphertext of uit de velden in de AAD.

### Negatief, en wat we aanvaarden
- Een ander of nieuwer hulpmiddel dat een onbekend veld naast de ciphertext zet, verliest dat veld zodra de gebruiker het bestand bij ons opent en opnieuw bewaart. Er bestaan vandaag geen zulke hulpmiddelen.
- Een hulpmiddel dat een onbekend veld zonder de zin wil lezen, kan dat bij onze versleutelde bestanden niet.

### Wat dit vraagt in de bouw
- `packages/core/src/crypto/fileCrypto.ts`: gebouwd in #12 (PR #77). Tests in `fileCrypto.test.ts` ("gemanipuleerde buitenste envelop").
- Spec `versleuteling.md` §11 punt 20. Bij aanvaarding: een verwijzing in `bestandsformaat.md` §8.7 en in de README van de ADR's.

## Wanneer herzien?

Als een ander hulpmiddel echt velden naast de ciphertext nodig heeft, of als we een canonieke JSON-vorm voor de AAD toch nodig hebben voor iets anders.

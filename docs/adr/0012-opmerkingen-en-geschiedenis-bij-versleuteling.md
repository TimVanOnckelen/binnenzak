# ADR-0012: Opmerkingen, geschiedenis en lock worden mee versleuteld

- **Status:** Voorgesteld
- **Datum:** 2026-12-14
- **Beslissers:** Tim (nog te beslissen)
- **Gerelateerd:** ADR-0001, ADR-0003, ADR-0004, ADR-0006; spec `docs/specs/bestandsformaat.md` §8 punt 7; [#12](https://github.com/TimVanOnckelen/binnenzak/issues/12), [#24](https://github.com/TimVanOnckelen/binnenzak/issues/24)

## Context

ADR-0003 legt de vorm van de envelop vast. `lock`, `history` en `comments` staan **naast** de
`payload`, en bij versleuteling wordt alleen de `payload` ciphertext (`"payload": "<base64>"`).

Met #24 bevatten die velden echte inhoud en persoonsgegevens:
- `comments[].text` is vrije tekst over een gezin of een persoon ("Sam meldde opnieuw ...");
- `comments[].by`, `history[].by` en `lock.by` zijn namen van begeleiders;
- `history[].at` toont wanneer wie aan een dossier werkte.

Versleutelt #12 alleen de payload, dan staan die gegevens als platte tekst in een bestand dat de
gebruiker als versleuteld beschouwt: in een mailbijlage, op een USB-stick of in een gedeelde map.
Dat is precies wat ADR-0004 laag 3 (wachtwoordzin voor losse bestanden) wil voorkomen. Spec §8
punt 7 vraagt daarom een beslissing vóór versleuteling of opmerkingen live gaan.

Een aanvaarde ADR passen we niet aan. Dit voorstel vult ADR-0003 aan voor het geval
`encryption != null`; het verandert niets aan onversleutelde bestanden.

## Beslissing (voorstel)

We versleutelen `comments`, `history` en de naam in `lock` **mee** met de payload, zodra
`encryption` niet `null` is:

1. Bij `encryption != null` bevat de ciphertext een object `{ payload, comments, history, lockBy }`
   in plaats van alleen de payload. In de envelop staan dan `comments: []`, `history: []` en, als
   er een lock is, `lock: { by: null, at, expiresAt }` (het tijdstip is nodig om zonder sleutel een
   verlopen lock te herkennen en bevat geen inhoud).
2. Een lezer zonder sleutel ziet dus alleen dat er een document is, van welke app, en wanneer het
   gewijzigd werd. Dat is dezelfde metadata als vandaag bij een versleutelde payload.
3. Tot #12 dit bouwt, **weigert de schrijver** een envelop met `encryption != null` en niet-lege
   `comments`, `history` of `lock` (`assertNoPlaintextCollaboration` in `@binnenzak/core`, #24).
   Liever een fout dan een bestand dat versleuteld lijkt en het niet is.
4. Samenvoegen (ADR-0006 laag 1) gebeurt na ontsleutelen, in de browser. Wie geen sleutel heeft,
   kan een versleuteld bestand niet samenvoegen; dat is aanvaard.

## Overwogen alternatieven

### A. Velden leesbaar laten, met een waarschuwing bij versleutelen
- Voordelen: geen wijziging aan de vorm van ADR-0003; samenvoegen en een lock lezen kan zonder sleutel.
- Nadelen: de gevoeligste vrije tekst staat onbeschermd in een bestand dat "versleuteld" heet. Een waarschuwing lezen mensen niet.
- Waarom niet: strijdig met de verwachting die ADR-0004 schept en met de eerlijke communicatie van ADR-0001.

### B. Bij versleutelen opmerkingen en geschiedenis altijd weglaten
- Voordelen: eenvoudig; bestaat al als "Kopie bewaren zonder opmerkingen" (#24).
- Nadelen: wie versleuteld samenwerkt, verliest opmerkingen en geschiedenis bij elke versleutelde bewaring. Dat is gegevensverlies.
- Waarom niet als standaard: wel bruikbaar als bewuste keuze bij een export naar buiten het team.

### C. Elk veld apart versleutelen (per opmerking een eigen ciphertext)
- Voordelen: samenvoegen op `id` blijft mogelijk zonder alles te ontsleutelen.
- Nadelen: meer ciphertexts en IV's om te beheren, meer kans op fouten, en de aantallen en tijdstippen lekken toch.
- Waarom niet: de winst is klein, het risico van eigen constructies groot (geen eigen cryptografie).

## Gevolgen

### Positief
- Een versleuteld bestand is echt onleesbaar zonder sleutel, ook de opmerkingen en namen.
- Onversleutelde bestanden en de huidige lezer veranderen niet.

### Negatief, en wat we aanvaarden
- Een lezer zonder sleutel ziet niet wie een versleuteld bestand vergrendelde, alleen tot wanneer.
- #12 moet de ciphertext-inhoud anders opbouwen dan "alleen de payload". De spec en het schema
  (`envelope.v1.schema.json`) krijgen daarvoor een aanvulling, met fixtures.

### Wat dit vraagt in de bouw
- #12: ciphertext = `{ payload, comments, history, lockBy }`; tests dat geen opmerking, naam of
  geschiedenisregel als platte tekst in een versleuteld bestand staat (markeertekst-test, spec §11).
- Spec §8 punt 7 verwijst naar deze ADR zodra ze aanvaard is.
- Los hiervan, en al van toepassing zonder #12: zolang de toestelsleutel van ADR-0004 er niet is,
  staan het plan én de opmerkingen en namen onversleuteld in IndexedDB. De app zegt dat in de
  uitleg bij het naamveld en in de cookieverklaring.

## Wanneer herzien?

Als samenwerken zonder sleutel (bv. een lock zien van een collega zonder wachtwoordzin) in de praktijk
nodig blijkt, of als #12 kiest voor een containerformaat (ADR-0003, alternatief A).

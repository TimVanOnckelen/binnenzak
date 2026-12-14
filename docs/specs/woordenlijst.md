# Woordenlijst (nl-BE)

Vlaamse termen die we in de interface, de documentatie en de teksten van binnenzak gebruiken (B-07). Alle teksten staan in `apps/gezinsplan/src/i18n/nl-BE.json`. Gebruik in de code `t('sleutel')`, nooit een letterlijke tekst: de lint-regel `binnenzak/geen-harde-teksten` bewaakt dat.

## Notatie

| Wat | Voorbeeld | Hoe |
|---|---|---|
| Datum | `14/12/2026` | `formatDate()` (Intl, `nl-BE`) |
| Tijd | `09:05` (24 uur) | `formatTime()` |
| Getal | `1.234,5` | `formatNumber()` |
| Aanspreking | je / jij, niet u | in alle teksten |

## Termen

| Gebruik | Niet gebruiken | Opmerking |
|---|---|---|
| begeleider | hulpverlener (als je de gebruiker bedoelt), coach | de gebruiker van de app (B-08) |
| jongere | cliënt, kind | de persoon over wie het plan gaat |
| gezin | familie (als het om het leefgezin gaat) | |
| jeugdhulp | jeugdzorg | Vlaams: Agentschap Opgroeien |
| gehandicaptenzorg | gehandicaptensector | VAPH: Vlaams Agentschap voor Personen met een Handicap |
| levensdomein | leefgebied | een thema in het plan (school, wonen, ...) |
| plan | dossier | het document dat de begeleider maakt |
| bewaren | opslaan | ook "bewaren als bestand" |
| toestel | apparaat | "op dit toestel" |
| afdrukken | printen | in de interface; "print" mag in code |
| bestand | file | |
| tabblad | tab | van de browser |
| wissen | verwijderen (van alles op het toestel) | "verwijderen" voor één onderdeel |
| ongedaan maken | undo | |
| gedeeld toestel | shared device | ADR-0007 |
| hulpvragen | prompts | de vragen die helpen een punt te bedenken |
| punt | detail | een lijn in een levensdomein |
| kolom | sectie | een deel van een punt |
| afbeelding | beeld, foto (foto enkel voor de profielfoto) | |
| privacyverklaring, cookieverklaring | privacybeleid | |
| e-mailadres | mailadres | |
| oriëntatie: liggend, staand | landscape, portrait | |

## Schrijfregels

- Kort en concreet, in de gebiedende wijs voor knoppen ("Bewaar als nieuw bestand").
- Een foutmelding bevat nooit inhoud, een naam of een bestandsnaam van de gebruiker (ADR-0001).
- Meervoud via `sleutel_one` en `sleutel_other` met de parameter `n`.

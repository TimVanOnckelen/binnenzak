# ADR-0013: Staffelmeldingen zonder e-mail uit het controlevlak

- **Status:** Voorgesteld
- **Datum:** 2026-12-15
- **Beslissers:** Tim (product owner), nog te beslissen
- **Gerelateerd:** ADR-0001, ADR-0005 (punt 1, 5 en 6), ADR-0010; B-11, B-13, B-23; [#20](https://github.com/TimVanOnckelen/binnenzak/issues/20), [#25](https://github.com/TimVanOnckelen/binnenzak/issues/25), [#32](https://github.com/TimVanOnckelen/binnenzak/issues/32); spec [`licentie-api.md`](../specs/licentie-api.md) §5.2 en §7.4; [leveranciersregister](../specs/leveranciers.md) (rij "Facturatie en mail")

## Context

B-11 zegt: seats dienen om te tellen en te signaleren. Bij een overschreden staffel krijgt de beheerder een melding, bij een zware overschrijding (+25%) volgt een gesprek. Issue #20 maakt dat concreet: een melding "in de app **en per e-mail naar het facturatieadres**", en bij +25% "een melding aan ons".

Letterlijk en automatisch gebouwd botst dat met aanvaarde beslissingen:

- **ADR-0005 punt 1:** de licentie-API kent alleen `tenants`, `subscriptions`, `seats` en `audit_log`, en bewaart **geen e-mailadressen**. Om zelf te mailen moet de API het facturatieadres kennen. De spec van de licentie-API (§5.2) houdt facturatiegegevens bewust buiten die database.
- **Spec licentie-API §7.4 en ADR-0001:** netwerk vanuit de API gaat alleen naar `login.microsoftonline.com` en de database. Een mail versturen vraagt een nieuw uitgaand domein en een mailleverancier.
- **ADR-0010:** een mailleverancier moet eerst getoetst in het register staan. De rij "Facturatie en mail" is nog niet gekozen; elk criterium staat op ⏳.
- **ADR-0005 punt 3:** de claims van de licentietoken liggen vast. Een melding "in de app" via een extra claim kan dus niet zonder nieuwe ADR.

Daarnaast is er B-13: één ontwikkelaar naast een job, facturatie gebeurt manueel. Het aantal klanten in v1 is klein (pilot).

## Beslissing

1. **De licentie-API berekent de staffelstatus, maar verstuurt niets.** Ze leidt bij het lezen af of een tenant `binnen`, `overschreden` of `zwaar-overschreden` is (actieve seats tegenover de staffelgrens van het abonnement). Er is geen achtergrondtaak, geen wachtrij en geen uitgaande verbinding.
2. **De beheerder ziet de melding in het beheerportaal**, via `GET /v1/tenant` (aantal actieve gebruikers, staffelgrens en status). Niet via de licentietoken: de claims van ADR-0005 blijven ongewijzigd.
3. **De e-mail naar het facturatieadres en het signaal "+25%" voor ons verlopen manueel**, net als de facturatie (ADR-0005 punt 6, B-13): het interne script voor ons (#25) toont welke tenants overschreden of zwaar overschreden zijn. De product owner mailt het facturatieadres vanuit de boekhouding of de mailbox van de (nog te kiezen) leverancier "Facturatie en mail". De licentie-API krijgt nooit een e-mailadres.
4. **Wat in zo'n mail mag staan:** de naam van de organisatie (uit de boekhouding), de staffel, het aantal actieve gebruikers en de datum van de telling. **Nooit** pseudonieme gebruikers-ID's, seat-ID's, namen van gebruikers, tijdstippen van aanmelding of een lijst van seats.

## Overwogen alternatieven

### A. De licentie-API mailt zelf (zoals het issue letterlijk vraagt)
- Voordelen: geen manueel werk, de klant krijgt de melding meteen.
- Nadelen: e-mailadressen in het controlevlak (strijdig met ADR-0005 punt 1), een nieuw uitgaand domein, een mailleverancier die nog niet getoetst is (ADR-0010), een tabel om bij te houden wat al verstuurd is, een cron of trigger, en een extra verwerking in de DPIA.
- Waarom niet: te veel nieuwe oppervlakte voor een paar klanten in v1, en het vraagt een afwijking van ADR-0005.

### B. Een webhook of melding van de API naar ons (bv. naar een eigen mailbox of chat)
- Voordelen: we zien een zware overschrijding meteen.
- Nadelen: opnieuw een uitgaand kanaal en een leverancier, plus het risico dat er meer meegaat dan een telling.
- Waarom niet: de product owner kijkt toch manueel bij elke factuur en verlenging. Een pull via het interne script volstaat.

### C. De melding als claim in de licentietoken, zodat elke app een banner toont
- Waarom niet: wijzigt de claims van ADR-0005, en toont de melding aan begeleiders die er niets aan kunnen doen. B-11 richt de melding aan de beheerder.

## Gevolgen

### Positief
- Geen nieuwe gegevens, geen nieuw domein en geen nieuwe leverancier in de licentie-API. De DPIA (#32) verandert niet voor het controlevlak.
- Klein te bouwen: een kolom, een berekening en een veld in een bestaand endpoint.

### Negatief, en wat we aanvaarden
- De e-mail komt niet automatisch. Een overschrijding kan dagen of weken onopgemerkt blijven tot de product owner het overzicht bekijkt of de beheerder het portaal opent. Dat is aanvaardbaar, want B-11 past de factuur toch pas bij de verlenging aan, en niemand wordt geblokkeerd.
- Het issue wordt smaller gebouwd dan letterlijk gevraagd: "per e-mail" betekent hier "door een mens, met een overzicht uit het systeem".
- Zolang #25 (intern script en beheerportaal) niet gebouwd is, bestaat de melding alleen als API-veld.

### Wat dit vraagt in de bouw
- Een additieve kolom voor de staffelgrens op `subscriptions`, ingevuld bij de activatie (#25).
- `GET /v1/tenant` geeft de grens en de status terug; de OpenAPI en de spec van de licentie-API worden aangevuld.
- Het interne script van #25 toont de status per tenant, zonder seats of pseudonieme ID's.
- Een korte procedure voor de product owner (wanneer kijken, welke tekst mailen).

## Wanneer herzien?

- Als het aantal klanten zo groeit dat manueel opvolgen niet meer lukt.
- Als de leverancier "Facturatie en mail" gekozen en getoetst is (ADR-0010) en automatische facturatie (Mollie of Stripe) in beeld komt. Dan kan een nieuwe ADR alternatief A heroverwegen, met de mail buiten het controlevlak.

# ADR-0013: Geautomatiseerde staffelmails via een aparte meldingsdienst

- **Status:** Aanvaard (de keuze van de mailprovider staat nog open, zie "Mailprovider")
- **Datum:** 2026-12-15
- **Beslissers:** Tim (product owner). De uitwerking (intern endpoint met dienstsleutel, alleen aggregaten, aparte meldingsdienst) is uitdrukkelijk **bevestigd door de PO op 2026-12-15**.
- **Gerelateerd:** ADR-0001, ADR-0005 (punten 1, 5 en 6), ADR-0010; B-11, B-13, B-23, B-27; [#20](https://github.com/TimVanOnckelen/binnenzak/issues/20), [#25](https://github.com/TimVanOnckelen/binnenzak/issues/25), [#32](https://github.com/TimVanOnckelen/binnenzak/issues/32); spec [`licentie-api.md`](../specs/licentie-api.md) §5.2 en §7.4; [leveranciersregister](../specs/leveranciers.md)

## Context

B-11 belooft dat een voorziening een melding krijgt als ze haar staffel overschrijdt, met een signaal voor ons vanaf +25%. De product owner wil die mails **geautomatiseerd**, niet manueel.

Er zijn drie botsingen als de licentie-API dat zelf zou doen:
- **ADR-0005 punt 1:** de licentie-API kent alleen `tenants`, `subscriptions`, `seats` en `audit_log`, en bewaart **geen e-mailadressen**.
- **Spec licentie-API §7.4:** de API maakt alleen verbinding met `login.microsoftonline.com` en de database. Een mailprovider is een nieuw uitgaand domein.
- **ADR-0010:** een mailprovider moet eerst als echt Europees getoetst zijn. De rij "Facturatie en mail" in het register is nog niet gekozen.

## Beslissing

1. **De licentie-API berekent de staffelstatus, maar verstuurt niets.** De status is `binnen`, `overschreden` of `zwaar-overschreden` (+25%), afgeleid uit de actieve seats en de staffelgrens van het abonnement. ADR-0005 blijft ongewijzigd: geen e-mailadressen en geen uitgaand verkeer naar een mailprovider.
2. **Een aparte meldingsdienst stuurt de mails automatisch.** Het is een kleine, losse dienst (`services/meldingen`) met:
   - **eigen gegevens:** alleen het **facturatiecontact** per organisatie (e-mailadres en naam van de contactpersoon van de klantorganisatie, B2B). Daarnaast het tijdstip van de laatste melding, om dubbele mails te vermijden. Er zijn geen gegevens van begeleiders;
   - **invoer:** dagelijks haalt de dienst per tenant **alleen geaggregeerde cijfers** op bij de licentie-API (staffel, grens, aantal actieve gebruikers, status), via een intern endpoint met een eigen dienstsleutel. Er komen nooit `oid`'s, seats of auditregels mee;
   - **uitvoer:**
     - een mail naar het facturatiecontact bij een overgang naar `overschreden` of `zwaar-overschreden`;
     - een signaal naar ons bij `zwaar-overschreden`;
     - hoogstens één mail per tenant per statusovergang, plus een herinnering na 30 dagen als de status blijft.
3. **Wat er in een mail staat:** de naam van de organisatie, de staffel, het aantal actieve gebruikers, de datum en wat er nu gebeurt (niemand wordt geblokkeerd, en de staffel wordt aangepast bij de verlenging). **Nooit** ID's, namen van begeleiders of planinhoud.
4. **De mailprovider moet echt Europees zijn (ADR-0010)** en wordt eerst getoetst in het register. De meldingsdienst spreekt de provider aan via een kleine interface, zodat de provider vervangbaar blijft.

### Mailprovider (open)

| Kandidaat | Stand |
|---|---|
| **Mailgun** (Sinch AB, SE) | Voorkeur van de PO. ⏳ E2: de dienst wordt uitgebaat door Mailgun Technologies, Inc. (VS). Laat schriftelijk bevestigen welke entiteit de contractpartij is voor EU-klanten, en dat geen entiteit buiten de EU toegang heeft tot de EU-regio. Zonder sluitend antwoord: niet gebruiken. |
| **Scaleway Transactional Email** (FR) | Terugval. Scaleway staat al in het register als terugval voor de hosting. |
| **Brevo** (FR) | Alternatief. |

## Overwogen alternatieven

### A. De licentie-API mailt zelf
- **Waarom niet:** dan komen er e-mailadressen in het controlevlak, en uitgaand verkeer naar een mailprovider, samen met de signeersleutel en de pseudonieme ID's. Dat vraagt een herziening van ADR-0005 en vergroot de impact van een lek.

### B. Manueel door de PO (het eerste voorstel van ADR-0013)
- **Waarom niet:** de PO wil geautomatiseerde mails (B-13 schaalt niet).

### C. De melding als claim in de licentietoken, zodat elke app een banner toont
- **Waarom niet:** de claims liggen vast in ADR-0005 punt 3. Bovendien zien begeleiders dan een factuurkwestie die alleen de beheerder aanbelangt.

## Gevolgen

### Positief
- Geautomatiseerd, en ADR-0005 blijft intact: het controlevlak met de signeersleutel kent geen e-mailadressen.
- De meldingsdienst ziet alleen cijfers per organisatie, nooit iets per gebruiker.

### Negatief, en wat we aanvaarden
- Een extra dienst om te beheren, met een eigen kleine database en een eigen secret (de dienstsleutel en de API-sleutel van de mailprovider).
- **Een nieuwe verwerking van persoonsgegevens:** het facturatiecontact van de klant. Dat hoort in de verwerkersovereenkomst en de privacyverklaring (#32).
- Een mailprovider die moet voldoen aan ADR-0010. Zolang er geen getoetste provider is, verstuurt de dienst niets (de livegangpoort, net als de licentie-API).

### Wat dit vraagt in de bouw
- **Licentie-API:** de staffelstatus in `GET /v1/tenant`, en een intern endpoint met **alleen aggregaten** voor de meldingsdienst, met een eigen dienstsleutel en zonder Entra-token (#20).
- **Meldingsdienst:** een nieuw issue in fase 2, met de provider-interface, deduplicatie, templates zonder ID's, tests en een livegangpoort.
- **Leveranciersregister:** de rijen voor de mailprovider (kandidaten).
- **Spec licentie-API §7.4:** het interne endpoint, dat niets uitstuurt.

## Wanneer herzien?

Als de mailprovider niet getoetst raakt, of als klanten meldingen via een ander kanaal willen (bv. in het beheerportaal of via de M365-tenant van de klant).

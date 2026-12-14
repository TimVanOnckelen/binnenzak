# ADR-0005: Licenties, een apart controlevlak, een JWT die offline werkt en zachte afdwinging

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §7; `docs/seats.html`; ADR-0001; B-10, B-11, B-13, B-15; [#18](https://github.com/TimVanOnckelen/gezinsplan/issues/18)–[#20](https://github.com/TimVanOnckelen/gezinsplan/issues/20), [#25](https://github.com/TimVanOnckelen/gezinsplan/issues/25)

## Context

binnenzak moet geld verdienen bij organisaties: een vast bedrag per voorziening, in staffels op basis van het aantal actieve gebruikers. Daarvoor moeten we weten wie mag inloggen en hoeveel actieve gebruikers er zijn. Tegelijk:
- mag daarbij **geen inhoud** passeren (ADR-0001);
- willen we zo **weinig mogelijk persoonsgegevens** (geen namen, geen e-mailadressen);
- moet de app **offline** blijven werken;
- mag een begeleider **nooit midden in een crisisgesprek** buitengesloten worden;
- bouwt één persoon dit naast een job, dus het moet klein en onderhoudsarm blijven.

## Beslissing

1. **Een apart controlevlak.** Een kleine licentie-API (serverless, EU-host, ADR-0008) die alleen kent:
   - `tenants`: tenant-ID;
   - `subscriptions`: staffel en einddatum;
   - `seats`: pseudonieme gebruikers-ID (`oid`/`sub`) en "laatst actief";
   - `audit_log`.

   Geen namen, geen e-mailadressen, geen inhoud. Namen haalt de beheerder op in de eigen browser via Graph.
2. **Een strikte API.** Schemavalidatie weigert elk onbekend veld, zodat er ook per ongeluk niets extra binnenkomt.
3. **Een licentietoken die offline werkt.** Een JWT, ondertekend met ES256, 7 dagen geldig. Claims: `sub`, `tid`, `apps`, `tier`, `deviceMode`, `features`, `exp`, `graceUntil`. De app verifieert de token lokaal met de JWKS.
4. **Toegang via de organisatie.** De beheerder zet gebruikers in de Entra-groep met de app-rol `Binnenzak.User`. Een seat wordt bezet bij de eerste aanmelding en komt vrij na 30 dagen inactiviteit of via "Vrijgeven".
5. **Zachte afdwinging:**
   - **staffel overschreden:** een melding aan de beheerder, aanpassing bij de verlenging, en niemand wordt geblokkeerd;
   - **licentie verlopen:** 14 dagen **gratie**, daarna **alleen-lezen**;
   - **openen en exporteren** werken **altijd**.
6. **Manuele facturatie in v1.** Factuur en overschrijving, met activatie via een intern script. Geen betaalprovider.

## Overwogen alternatieven

### A. Een server-side controle bij elke actie (online licentiecheck)
- **Waarom niet:** dan werkt de app niet offline, valt alles uit als onze API faalt, en lekt er meer metadata (gebruikspatronen).

### B. Licentiesleutels (een serienummer per organisatie) zonder SSO
- **Voordelen:** heel eenvoudig.
- **Nadelen:** sleutels worden gedeeld, we kunnen geen actieve gebruikers tellen voor de staffels, en IT heeft geen controle.
- **Waarom niet:** past niet bij het staffelmodel en de verwachtingen van IT.

### C. Licenties via de Microsoft-marketplace (AppSource / SaaS-offer)
- **Voordelen:** facturatie via de bestaande Microsoft-relatie van de klant.
- **Nadelen:** complexe certificering en een marktplaatscommissie, en het is alleen voor Microsoft.
- **Waarom niet nu:** te zwaar voor één ontwikkelaar. Kan later als extra verkoopkanaal.

### D. Harde afdwinging (blokkeren zodra iets niet klopt)
- **Waarom niet:** dat is onaanvaardbaar in de zorg, en de gegevens zijn bovendien van de klant (ADR-0001).

## Gevolgen

### Positief
- Minimale persoonsgegevens, dus een kleine verwerkersovereenkomst.
- Werkt offline en is robuust bij een storing van onze API (tot 7 dagen plus gratie).
- IT beheert de toegang in de eigen Entra, en wij hoeven niet in hun groepen te kijken.

### Negatief, en wat we aanvaarden
- **Een technisch onderlegde gebruiker kan de controle omzeilen.** Alles draait in de browser, en de code is publiek (ADR-0009). Licenties zijn hier een drempel en een contractuele afspraak, geen kopieerbeveiliging. Organisaties betalen voor de goedkeuring door IT, support en integraties.
- De telling op basis van inactiviteit is een benadering. Iemand die vertrekt, telt nog tot 30 dagen mee.
- Sleutelrotatie moet procesmatig gebeuren, met het risico op fouten.

### Wat dit vraagt in de bouw
- Een OpenAPI-spec, ES256-ondertekening, JWKS met `kid` en een rotatieprocedure.
- `@binnenzak/license` met de states `active`, `grace` en `readonly`, en tests voor elke overgang.

## Wanneer herzien?

Bij misbruik op grote schaal, of als klanten facturatie via een marketplace eisen.

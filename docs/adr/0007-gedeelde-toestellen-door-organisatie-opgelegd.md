# ADR-0007: Gedeelde toestellen, de organisatie legt de modus op

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §9.3; ADR-0004, ADR-0005; B-01; [#13](https://github.com/TimVanOnckelen/gezinsplan/issues/13)

## Context

In leefgroepen, op diensten en in teamlokalen delen begeleiders vaak één pc, soms met één gedeelde Windows-login. Vandaag staat het plan van Gezinsplan onversleuteld in `localStorage`, zodat de volgende gebruiker het kan zien. Versleuteling met een toestelsleutel (ADR-0004) helpt daar niet tegen: wie in hetzelfde browserprofiel zit, kan gewoon ontgrendelen.

Een begeleider die zelf moet aangeven "dit is een gedeeld toestel" vergeet dat, of weet niet dat het nodig is.

## Beslissing

1. **Er zijn twee toestelmodi**: `personal` en `shared`.
2. **De organisatie bepaalt de modus**, niet de gebruiker. Dat kan:
   - via `config.json` van de organisatie (zelf gehost);
   - via een beleid in de licentietoken (`deviceMode`), per tenant, met later een uitzondering per groep;
   - met als standaard voor een organisatielicentie: wat de organisatie bij de onboarding kiest.
3. **In de modus `shared`:**
   - geen IndexedDB- of localStorage-cache van inhoud of tokens;
   - de MSAL-cache in `sessionStorage`;
   - de service worker cachet alleen de app-shell, geen gegevens;
   - alles wordt gewist bij afmelden, bij het sluiten van het tabblad en na inactiviteit (standaard 15 min);
   - een duidelijke badge "Gedeeld toestel" in de header.
4. **De gratis versie zonder organisatie** heeft een knop "Wis alles op dit toestel" en een uitleg, maar legt niets op.

## Overwogen alternatieven

### A. De gebruiker kiest bij het aanmelden ("Is dit een gedeeld toestel?", zoals bij webmail)
- **Voordelen:** flexibel.
- **Nadelen:** mensen kiezen fout of klikken het weg. De organisatie kan het risico niet beheersen.
- **Waarom niet:** het risico ligt bij de organisatie, dus ook de keuze.

### B. Altijd de modus `shared` bij een licentie
- **Voordelen:** het veiligst en het eenvoudigst.
- **Nadelen:** vaker opnieuw aanmelden, geen offline werk en geen cache. Dat is hinderlijk op persoonlijke laptops.
- **Waarom niet:** de meeste begeleiders hebben ook een persoonlijk toestel. De organisatie kan dit wel als standaard kiezen.

### C. Toestelherkenning (Intune of een compliance-status)
- **Waarom niet nu:** complex, alleen voor Microsoft, en de browser ziet het niet betrouwbaar. Eventueel later als bron voor de modus.

## Gevolgen

### Positief
- Het grootste risico in de praktijk (een gedeelde pc) is aangepakt op een manier die de organisatie onder controle heeft.
- Het is goed uit te leggen in de DPIA.

### Negatief, en wat we aanvaarden
- In de modus `shared` moet je vaker aanmelden en werkt de app niet offline. Dat toetsen we met de pilot.
- Een modus per tenant is grof. Gemengde omgevingen (persoonlijke laptops en gedeelde pc's) vragen later een uitzondering per groep.
- Wissen bij het sluiten van een tabblad is niet 100% betrouwbaar (crash). Daarom bewaren we in deze modus helemaal niets in blijvende opslag.

### Wat dit vraagt in de bouw
- Een Playwright-test die na afmelden controleert dat IndexedDB, localStorage en Cache Storage leeg zijn.
- Documentatie voor IT over hoe ze de modus instellen.

## Wanneer herzien?

Als de pilot toont dat gemengde omgevingen de norm zijn, of dat opnieuw aanmelden in de modus `shared` onwerkbaar is.

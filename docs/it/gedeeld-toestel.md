# Modus "gedeeld toestel": handleiding voor IT

Voor wie Gezinsplan beheert in een organisatie waar begeleiders een pc delen: een leefgroep, een dienst, een teamlokaal. Beslissing: [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md), [B-01](../specs/beslissingen.md). Issue: #13.

## Wat de modus doet

In de modus `shared` bewaart Gezinsplan **niets blijvend** op het toestel.

- Het plan staat alleen in het geheugen van het tabblad. Er is geen IndexedDB-database en er staat niets in `localStorage`, ook geen instellingen zoals het papierformaat.
- **Bij elke start** wist de app eerst alles wat er nog van deze website in de browser staat (IndexedDB, `localStorage`, Cache Storage), zonder het te lezen. Pas daarna verschijnt de app.
- **Bij "Afmelden en wissen"** (menu Bestand) wist de app ook `sessionStorage`, en herlaadt naar het scherm "Je sessie is beëindigd". Vorige brengt het plan niet terug. **Ook de andere open tabbladen van Gezinsplan** in dezelfde browser stoppen meteen: het tabblad waarin je afmeldt, stuurt een bericht op het kanaal `gezinsplan-sessie` via `BroadcastChannel` (blijft in de browser, bevat geen inhoud), en elk ander tabblad wist dan zijn eigen geheugen en `sessionStorage` en toont hetzelfde scherm.
- **Na inactiviteit** (standaard 15 minuten) wordt **dat tabblad** gewist, op dezelfde manier. Elk tabblad heeft zijn eigen timer: een ander tabblad waarin iemand nog aan het werk is, blijft open, en wordt gewist na zijn eigen inactiviteit. Activiteit en "Ik werk verder" gelden alleen voor het eigen tabblad (B-46). Wie in twee tabbladen werkt, krijgt in het stille tabblad een waarschuwing en kan daar "Ik werk verder" kiezen. Het scherm zegt dan "Wat in dit tabblad stond, is gewist". Een minuut vooraf verschijnt de waarschuwing "Werk je nog verder?", met de knop "Ik werk verder" (bij een timeout van 1 of 2 minuten: 20 tot 40 seconden vooraf). Alleen toetsen, klikken, scrollen, tikken en typen tellen als activiteit; een bewegende muis niet.
- **Bij het sluiten van het tabblad** is er niets te wissen, want er staat niets. Is het plan nog niet als bestand bewaard, dan vraagt de browser eerst om bevestiging.
- In de topbar staat de badge **"Gedeeld toestel"**, met uitleg als je erop klikt. De opslagbadge zegt "Alleen in dit tabblad".
- **De gebruiker kan de modus niet uitzetten.** Er is geen schakelaar, geen instelling en geen URL-parameter.

Wat begeleiders willen bewaren, moeten ze als bestand bewaren (Bestand > Bewaren als bestand), op de plek die de organisatie afspreekt.

## Hoe je de modus aanzet

### Zelf gehoste versie: `config.json` bij de build

De modus wordt **bij de build** vastgelegd, niet bij het openen van de pagina. Waarom: de app mag van zijn Content-Security-Policy geen verbinding maken met de eigen website (`connect-src` zonder `'self'`, ADR-0002 en architectuur §8.1). Een `config.json` die de browser ophaalt, zou die regel breken.

1. Zet een bestand `config.json` in de **root van je fork** van de repository. Een voorbeeld staat in [`config.voorbeeld.json`](config.voorbeeld.json):

   ```json
   { "deviceMode": "shared", "idleTimeoutMinutes": 15 }
   ```

   Of zet het ergens anders, en wijs ernaar met de omgevingsvariabele `BINNENZAK_CONFIG` (relatief aan `apps/gezinsplan`, of een absoluut pad).

2. Bouw zoals gewoonlijk: `npm ci` en `npm run build`. De build meldt `Toestelmodus: shared (uit …/config.json)`.

3. Publiceer de map `dist/` op je eigen hosting, met de security-headers uit `hosting/security-headers.json`.

Velden:

| Veld | Verplicht | Waarden |
|---|---|---|
| `deviceMode` | ja | exact `"personal"` of `"shared"` (kleine letters) |
| `idleTimeoutMinutes` | nee | een geheel getal van 1 tot 120. Standaard 15. Geldt alleen bij `shared` |
| `$comment` | nee | vrije tekst voor jezelf |

**Een fout laat de build falen.** Een onbekend veld (ook een tikfout zoals `devicemode`), een andere schrijfwijze (`"Shared"`), een timeout buiten 1-120 of ongeldige JSON geeft een duidelijke foutmelding, en er komt geen build. Zo bouw je nooit per ongeluk stil de gewone modus terwijl je de gedeelde bedoelde. Een bestand dat met Kladblok bewaard werd (met BOM), werkt wel.

Zonder `config.json` bouw je de gewone modus (`personal`). Dat is de build die wij publiceren.

### Via de licentie (nog niet beschikbaar)

Later legt de organisatie de modus vast bij de onboarding, en komt hij mee in de licentietoken (`deviceMode`, ADR-0005, issues #18-20). **Dat is nog niet beschikbaar.** Tot dan kan een organisatie op onze gehoste versie de modus niet opleggen; alleen een zelf gehoste build kan het.

Als meerdere bronnen iets zeggen, wint altijd `shared`.

## Wat er gebeurt bij de eerste start

Bij de eerste start van een build in de modus `shared` wist de app alles wat Gezinsplan in die browser op dat toestel bewaarde. **Plannen die daar nog lokaal stonden uit de gewone modus, zijn daarna weg.** Laat begeleiders vóór de overstap hun plannen als bestand bewaren.

Dat geldt per website (origin): alleen gegevens van het adres waarop je de gedeelde build publiceert, worden gewist. Publiceer de gedeelde build dus op een eigen adres als op hetzelfde adres ook persoonlijke toestellen werken.

Kan niet alles gewist worden, meestal omdat een ander tabblad van dezelfde website nog openstaat, dan start de app toch (in het geheugen) en meldt: "Niet alles kon gewist worden. Sluit de andere tabbladen van binnenzak."

## Grenzen

De modus beperkt wat Gezinsplan zelf achterlaat. Hij kan niet alles op het toestel controleren:

- **Geëxporteerde bestanden** (`.binnenzak`, PNG, SVG) blijven staan waar ze bewaard werden, meestal in **Downloads**.
- **Afdrukken**: de afdrukwachtrij van Windows en een printer met geheugen kunnen een kopie houden.
- **Klembord**: wat iemand kopieert, blijft op het klembord tot iets anders gekopieerd wordt.
- **Gesloten tabblad heropenen** (Ctrl+Shift+T): de browser laadt de app opnieuw, en die start leeg. Wel kan de browser `sessionStorage` herstellen; nu staat daar niets van Gezinsplan in, maar dat moet de latere aanmelding met Microsoft (#21) opvangen.
- **Andere browsers of browserprofielen**: "Afmelden en wissen" bereikt alleen de tabbladen in dezelfde browser en hetzelfde profiel. Een Gezinsplan dat in een andere browser of in een InPrivate-venster openstaat, wordt daar apart gewist (na inactiviteit of bij sluiten).
- **Een bevroren tabblad**: een browser kan een tabblad op de achtergrond bevriezen of uit het geheugen halen om energie te sparen. Het bericht bij afmelden komt dan aan zodra het tabblad weer actief wordt, vóór iemand het kan gebruiken; een uit het geheugen gehaald tabblad laadt opnieuw en start leeg.
- **Een technisch onderlegde gebruiker** kan via de ontwikkelaarstools van de browser de modus omzeilen. De modus beschermt tegen vergeten en tegen de volgende gebruiker, niet tegen iemand die bewust gegevens wil bewaren.
- **Een crash** van de browser of de pc laat geen inhoud van Gezinsplan achter, omdat er niets blijvend bewaard wordt.
- **Inactiviteit**: wissen na inactiviteit gooit werk weg dat niet als bestand bewaard is. De waarschuwing vooraf en de bevestiging bij afmelden beperken dat. Kies de timeout samen met de teams.

## Aanbevolen browserbeleid voor gedeelde pc's

Een aanbeveling, zonder garantie: controleer de exacte namen en de werking in de beleidsdocumentatie van je browserversie, en test eerst op één toestel.

- **Browsegegevens wissen bij afsluiten** (Edge en Chrome: het beleid "ClearBrowsingDataOnExitList" of vergelijkbaar), minstens voor cookies, sitegegevens en cache.
- **Automatisch invullen uitzetten** voor formulieren ("AutofillAddressEnabled" en "AutofillCreditCardEnabled" op uit). In de modus `shared` zet Gezinsplan zelf `autocomplete="off"` op zijn velden, ook op het naamveld bij de opmerkingen. Op een persoonlijk toestel vraagt het naamveld `autocomplete="name"` (WCAG 1.3.5), zodat de browser het eigen profiel kan voorstellen. Een browserbeleid blijft een tweede laag.
- **Wachtwoordbeheer uitzetten** op gedeelde profielen ("PasswordManagerEnabled" op uit).
- **De map Downloads opkuisen** bij afmelden van Windows, bijvoorbeeld met een aanmeldscript of Opslagzintuig.
- Waar het kan: **een eigen Windows-account per begeleider** in plaats van één gedeelde login. Dat beschermt ook alles buiten de browser.

## Signaleringsplan

Signaleringsplan (`/signaleringsplan/`) volgt dezelfde modus, met dezelfde `config.json` (issue #188). Wat hierboven over Gezinsplan staat, geldt ook hier:

- Het plan staat alleen in het geheugen van het tabblad. Geen IndexedDB, niets in `localStorage` of Cache Storage, geen cookies. Bij elke start wist de app eerst wat er van de website in de browser staat.
- **"Afmelden en wissen"** staat in de knoppenrij en in het "Technisch overzicht". Het wist alles van binnenzak in die browser, ook `sessionStorage`, en ook de andere open tabbladen van binnenzak (Gezinsplan en Signaleringsplan luisteren op hetzelfde kanaal). Daarna verschijnt het startscherm met de melding "Je bent afgemeld".
- **Na inactiviteit** wordt dat tabblad gewist, na de waarschuwing "Werk je nog verder?". Elk tabblad heeft zijn eigen timer (B-46). Daarna verschijnt het startscherm met een melding.
- **Het "Technisch overzicht"** toont elke database en sleutel die Signaleringsplan kan gebruiken, met doel, bewaartermijn en wat er op een gedeeld toestel mee gebeurt.
- **De vlag `binnenzak_device_shared`** in `sessionStorage` blijft na afmelden staan als de licentie de modus oplegde. Ze bevat alleen `1` en kan de modus alleen strenger maken.

### Downloads en de map Downloads

In Safari en Firefox (en in Chrome of Edge zonder de File System Access API) maakt "Bewaren als bestand" een download. Dat geldt ook voor de PDF en de Word-export. Een download komt in de map **Downloads** terecht, en die kan de app niet wissen. Daarom toont Signaleringsplan op een gedeeld toestel vóór elke download de waarschuwing "Dit is een gedeeld toestel. Het bestand blijft in de map Downloads staan, ook nadat je afmeldt. …", met de knoppen "Toch downloaden" en "Annuleren". De voorgestelde bestandsnaam bevat nooit de naam van de cliënt.

Met de File System Access API (Chrome, Edge) kiest de begeleider zelf de map en het bestand: dan verschijnt de waarschuwing niet. Kies je het browserbeleid, zorg dan dat begeleiders standaard in de map van de organisatie bewaren, en dat de map Downloads op gedeelde pc's regelmatig leeggemaakt wordt (bijvoorbeeld bij afmelden van Windows).

### Aanbevolen configuratie voor leefgroepen

```json
{ "deviceMode": "shared", "idleTimeoutMinutes": 10 }
```

Een kortere termijn dan de standaard van 15 minuten beperkt hoe lang een vergeten tabblad open blijft, maar laat begeleiders vaker "Ik werk verder" kiezen. De definitieve waarde beslist de organisatie samen met de teams; de PO en de pilot (#191) geven een aanbeveling.

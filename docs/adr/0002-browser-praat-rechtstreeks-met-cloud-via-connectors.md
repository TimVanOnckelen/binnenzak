# ADR-0002: De browser praat rechtstreeks met de cloud, via connectors

- **Status:** Aanvaard
- **Datum:** 2026-12-14
- **Beslissers:** Tim
- **Gerelateerd:** architectuur §5.3 en §6; ADR-0001; B-03, B-06, B-14; [#11](https://github.com/TimVanOnckelen/gezinsplan/issues/11), [#21](https://github.com/TimVanOnckelen/gezinsplan/issues/21)–[#23](https://github.com/TimVanOnckelen/gezinsplan/issues/23)

## Context

Volgens ADR-0001 staat de inhoud op het toestel of in de cloud van de organisatie. Er zijn twee manieren om die cloud te bereiken: via een server van ons die namens de gebruiker Graph of Drive aanspreekt, of rechtstreeks vanuit de browser. We willen ook meerdere opslagplekken ondersteunen (lokaal, bestand, OneDrive, SharePoint, later Google) zonder dat elke app daar apart mee rekening moet houden.

## Beslissing

1. **De browser spreekt de cloud rechtstreeks aan.** De app gebruikt OAuth 2.0 met PKCE (MSAL voor Microsoft, Google Identity Services voor Google). Access tokens voor Graph of Drive **verlaten de browser nooit**.
2. **We vragen de kleinst mogelijke scopes:**
   - `Files.ReadWrite.AppFolder` voor persoonlijke opslag;
   - `Sites.Selected` voor teammappen, waarbij de beheerder één site toekent;
   - `drive.file` voor Google.
3. **Alle opslag loopt via één interface `StorageConnector`** in `@binnenzak/connectors`, met `list`, `open`, `save(ifMatch)`, `delete` en `capabilities`. Apps kennen alleen die interface.
4. **Eerste connectors:** `indexeddb`, `file` (File System Access API met download/upload als terugval voor Safari en iOS), `onedrive` en `sharepoint`. Google volgt na de pilot.

## Overwogen alternatieven

### A. Een backend-proxy die Graph of Drive aanspreekt
- **Voordelen:** refresh tokens aan de serverkant, geen CORS-zorgen, centrale logging.
- **Nadelen:** de inhoud passeert onze server (strijdig met ADR-0001), we bewaren tokens met toegang tot de bestanden van de klant, en we worden een doelwit.
- **Waarom niet:** strijdig met het fundament.

### B. Ruime scopes (`Files.ReadWrite.All`, `Sites.ReadWrite.All`)
- **Voordelen:** eenvoudiger, want de gebruiker kan overal bestanden kiezen.
- **Nadelen:** IT keurt zulke rechten zelden goed, en de impact bij misbruik is groot.
- **Waarom niet:** goedkeuring door IT is cruciaal voor ons verkoopsmodel.

### C. Synchronisatiebibliotheek van een derde partij (bv. een hosted sync-dienst)
- **Waarom niet:** dan staat de inhoud bij een derde partij, strijdig met ADR-0001.

## Gevolgen

### Positief
- Er gaat geen inhoud over onze infrastructuur, en IT ziet beperkte en uitlegbare rechten.
- Een nieuwe opslagplek betekent een nieuwe connector, zonder wijzigingen aan de apps.

### Negatief, en wat we aanvaarden
- In de browser is er geen langlevend refresh token. Gebruikers moeten periodiek stil of met één klik opnieuw aanmelden.
- `Sites.Selected` vraagt een extra stap van de beheerder (via PowerShell of Graph). Dat vangen we op met de IT-handleiding ([#26](https://github.com/TimVanOnckelen/gezinsplan/issues/26)).
- Op Safari en iOS ontbreekt de File System Access API. Lokaal werkt daar met IndexedDB en download/upload, wat minder vlot is.
- Elke connector moet zelf conflictdetectie (eTag) en offline-gedrag goed implementeren. Gedeelde contracttests dwingen dat af.

### Wat dit vraagt in de bouw
- Connector-contracttests die tegen elke connector draaien.
- `connect-src` in de CSP beperkt tot `graph.microsoft.com`, `login.microsoftonline.com`, de Google-API's en onze licentie-API.

## Wanneer herzien?

Als Microsoft of Google browser-tokens zo inperken dat een bruikbare SPA-flow onmogelijk wordt, of als een klant een opslagplek vraagt zonder API die vanuit de browser bereikbaar is.

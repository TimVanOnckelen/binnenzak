# Spec: de licentie-API (controlevlak)

- **Status:** Ontwerp, bij [#18](https://github.com/TimVanOnckelen/binnenzak/issues/18) (`tier:kritiek`). Vraagt een menselijke review van de security- en privacykeuzes (werkwijze, menselijke poort 3) en antwoorden op de open vragen in §11.
- **Bron van de beslissingen:** [ADR-0005](../adr/0005-licenties-gescheiden-controlevlak-offline-jwt.md) (apart controlevlak, vier tabellen, strikte API, ES256-token, app-rol `Binnenzak.User`, zachte afdwinging), [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md) (nooit inhoud), [ADR-0010](../adr/0010-europese-leveranciers.md) en B-23 (Bunny.net, onder voorbehoud van E2/E3), B-11 (niemand geblokkeerd door een volle staffel), B-13 (klein, serverless, manuele facturatie), B-15 (14 dagen gratie). Voor #20: [ADR-0013](../adr/0013-staffelmails-via-aparte-meldingsdienst.md) (staffelstatus in de API, mails via een aparte meldingsdienst), B-27 (meldingsdienst), B-28 (seat vrij op dag 31) en B-29 (staffels 25/100/500, zwaar vanaf +25%). Bij twijfel wint een aanvaarde ADR.
- **Afhankelijk van:** [spec licentietoken](licentietoken.md) (#19, gesloten). Die spec legt de token vast; §4.4 daar zijn verplichtingen voor deze API. Deze spec herhaalt ze niet, maar verwijst ernaar.
- **Grens met andere issues:** staffels tellen (§4.3, §4.7) is [#20](https://github.com/TimVanOnckelen/binnenzak/issues/20); de mails zelf verstuurt de meldingsdienst ([#101](https://github.com/TimVanOnckelen/binnenzak/issues/101), ADR-0013). Onboarding, manuele activatie, het beheerportaal en het interne script zijn [#25](https://github.com/TimVanOnckelen/binnenzak/issues/25). De DPIA en de verwerkersovereenkomst zijn [#32](https://github.com/TimVanOnckelen/binnenzak/issues/32). Aanmelden met MSAL in de app is een apart issue.

De woorden **moet**, **mag** en **mag niet** zijn normatief.

## 0. Samenvatting

| Vraag | Antwoord |
|---|---|
| Wat | Een serverless API op `https://api.binnenzak.be`: SSO-token in, licentietoken uit, plus vier beheer-endpoints en één intern endpoint voor de meldingsdienst (§4.7) |
| Waar | Bunny.net Edge Scripting met Bunny Database (B-23). **Productie pas na** de schriftelijke antwoorden van Bunny op alle vragen van Q-03 (1 tot 5) en E1 tot E5 aangetoond in het leveranciersregister (§8.1). Terugval: Scaleway (ADR-0010) |
| Identiteit | Alleen Microsoft Entra ID in v1 (B-14). Google volgt na de pilot |
| Wie mag wat | App-rol `Binnenzak.User` voor `POST /v1/token`. App-rol `Binnenzak.Admin` voor de beheer-endpoints (§3.3). Allebei beheerd in de Entra van de klant |
| Gegevens | `tenants`, `subscriptions`, `seats`, `audit_log` (ADR-0005), plus twee technische tabellen. **Geen namen, geen e-mailadressen, geen inhoud, geen IP-adressen** |
| Strikt | Elk request: onbekende velden, onbekende queryparameters en te grote bodies worden geweigerd met `400` |
| Bron van de waarheid | `services/license-api/openapi.yaml` (OpenAPI 3.1). Deze spec beschrijft het gedrag; de OpenAPI beschrijft het contract. Verschillen zijn een bug |
| Deploy | Via CI vanaf `main`, achter een poortvariabele. Rollback via CI naar een eerdere commit op `main`. CI krijgt **nooit** toegang tot de database |

## 1. Dreigingsmodel

**Wat we beschermen:**
1. dat er nooit inhoud, namen of e-mailadressen op onze server komen (ADR-0001, ADR-0005);
2. de privésleutel die licentietokens tekent;
3. de scheiding tussen tenants: een beheerder ziet alleen de eigen tenant;
4. de beschikbaarheid (een storing mag niemand buitensluiten: de app werkt 7 dagen offline plus gratie).

**Tegen wie:**
- een aanvaller zonder geldig token (scannen, misbruik van rekenkracht, vervalste tokens);
- een geldige gebruiker van tenant A die gegevens van tenant B probeert te lezen of te wijzigen;
- een gebruiker die per vergissing of met opzet extra gegevens meestuurt;
- een Graph-token dat per vergissing naar ons komt (ADR-0001: wij mogen niets kunnen lezen).

**Bewust niet tegengehouden:**
- een technisch onderlegde gebruiker die de client aanpast (ADR-0005, gevolgen);
- een gecompromitteerde CI of Bunny-account. Dat is een risico van de leveranciersketen, afgedekt door ADR-0010 en het register, niet door de code. We beperken wel wat CI kan (§8).

## 2. Transport en algemene regels

- Alleen HTTPS op `api.binnenzak.be` (CNAME bij Vimexx naar Bunny). HTTP krijgt geen antwoord met inhoud (de Pull Zone forceert HTTPS).
- Alle antwoorden: `Content-Type: application/json; charset=utf-8`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Strict-Transport-Security: max-age=31536000`. Alles behalve de JWKS heeft `Cache-Control: no-store`.
- **CORS:** `Access-Control-Allow-Origin` alleen voor een exacte origin uit de configuratie (v1: `https://app.binnenzak.be`; tijdens de overgang ook `https://binnenzak.b-cdn.net`). Geen `*` behalve op de JWKS. Geen `Access-Control-Allow-Credentials`. Toegelaten headers: `Authorization`, `Content-Type`. Methodes: `GET`, `POST`. `Access-Control-Max-Age: 600`. Een preflight met een andere origin, methode of header krijgt `403` zonder CORS-headers.
- **Methode niet toegelaten** op een bekend pad: `405` met `Allow`. Onbekend pad: `404`.
- **Grootte (vóór elke andere verwerking):** body hoogstens **2 KB** (architectuur §7.6), `Authorization`-header hoogstens **8 KB**, URL hoogstens **2 KB**. Te groot: `413` of `431`, zonder de inhoud te lezen of te loggen.
- **Body:** endpoints met `POST` aanvaarden **geen body of exact `{}`** (na whitespace). Een andere body, ook `{"x":1}`, `[]` of `null`, geeft `400 ongeldig-verzoek`. Is er een body, dan moet `Content-Type` `application/json` zijn, anders `415`.
- **Queryparameters:** alleen die uit de OpenAPI van het endpoint. Een onbekende, een dubbele of een ongeldige parameter geeft `400 ongeldig-verzoek`. Dit geldt ook voor endpoints zonder parameters.
- **Foutformaat:** altijd exact `{ "code": "<foutcode>" }` (§6). Nooit een echo van de invoer, nooit een stacktrace, nooit een vrije tekst.

## 3. Authenticatie en autorisatie

### 3.1 Het Entra-token (bearer)

De client stuurt `Authorization: Bearer <access token voor onze API>`. Dat is een **access token** met onze API als audience, uit dezelfde MSAL-sessie als het Graph-token, maar een apart token (architectuur §7.3). Vereist in de app-registratie: `accessTokenAcceptedVersion: 2`, een gepubliceerde scope `license.read`, de app-rollen `Binnenzak.User` en `Binnenzak.Admin`, en "Gebruikerstoewijzing vereist" in de enterprise app van de klant.

**Volgorde van validatie** (alles moet slagen, anders `401 ongeldig-sso-token`, behalve waar anders vermeld):

1. Schema `Bearer`, token alleen `[A-Za-z0-9_.-]`, precies drie delen, hoogstens 8 KB.
2. Header als JSON: `alg` exact `RS256`, `kid` aanwezig (`^[A-Za-z0-9_-]{1,128}$`). Toegelaten headervelden: `typ`, `alg`, `kid`, `x5t`. **Elk ander veld weigeren**, in het bijzonder `jku`, `jwk`, `x5u`, `x5c`, `crit` en `nonce` (een Graph-token heeft een `nonce` in de header en kan door ons niet gevalideerd worden; het wordt geweigerd en niet gelogd).
3. Sleutel opzoeken op `kid` in de JWKS van Microsoft: `https://login.microsoftonline.com/common/discovery/v2.0/keys` (een toegestaan domein, CLAUDE.md). Alleen sleutels met `kty: "RSA"` en `use: "sig"` (of zonder `use`). Cache in het geheugen van de isolate: 24 uur. Onbekende `kid`: één keer opnieuw ophalen, hoogstens één keer per 5 minuten per isolate. Lukt het ophalen niet en is er geen cache: `503 tijdelijk-niet-beschikbaar`. Bij een lege cache hoogstens één poging per 10 s. Gelijktijdige requests **delen** de lopende fetch (één promise per isolate): ze wachten erop in plaats van een `503` te krijgen, en starten zelf geen fetch (#96).
4. Handtekening controleren met WebCrypto: `importKey('jwk', …, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' })` en `verify`. Sleutels korter dan 2048 bits weigeren.
5. **Pas daarna** de payload als JSON parsen (gewoon object, geen `__proto__` kopiëren) en controleren:

| Claim | Regel |
|---|---|
| `ver` | Exact `"2.0"` |
| `aud` | Exact de client-ID van onze app-registratie (configuratie `ENTRA_AUDIENCE`). Een string, geen array. **Elke andere audience weigeren**, ook `https://graph.microsoft.com` en `00000003-0000-0000-c000-000000000000` |
| `azp` | Exact dezelfde client-ID als `aud` (`ENTRA_AUDIENCE`), als string: de SPA en de API delen één app-registratie (architectuur §6.2). Ontbreekt `azp`, of is het een andere app, een array of geen string: weigeren (E20). Waarom: `aud` zegt alleen voor wie het token bestemd is; zonder deze regel kan elke andere app met toestemming voor `license.read` (bv. via consent-phishing) seats en de audit lezen. Geen terugval op `appid` (een v1-claim). Krijgt de SPA ooit een eigen registratie, dan komt er een aparte configuratiewaarde (#96) |
| `tid` | GUID (`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`, kleine letters) |
| `iss` | Exact `https://login.microsoftonline.com/<tid>/v2.0`, met de `tid` uit hetzelfde token. Geen ander formaat (geen v1 `sts.windows.net`) |
| `oid` | GUID. Wordt de pseudonieme gebruikers-ID (`sub` in onze token en `user_id` in `seats`) |
| `exp`, `nbf`, `iat` | Integers. `nbf` ≤ nu + 300 s, `exp` > nu − 300 s, `iat` ≤ nu + 300 s |
| `scp` | Aanwezig, en bevat het woord `license.read` (spatiegescheiden). Een token zonder `scp` (app-only, `idtyp: "app"`) weigeren |
| `roles` | Array van strings. Bevat `Binnenzak.User` (voor `/v1/token`) of `Binnenzak.Admin` (voor beheer). Ontbreekt de juiste rol: **`403 geen-app-rol`** |
| andere claims | **Genegeerd en nooit gelezen buiten de validatie.** In het bijzonder `name`, `preferred_username`, `upn`, `email`, `given_name`, `family_name`, `ipaddr`, `unique_name`: de validator geeft een getypt object terug met **alleen** `tid`, `oid`, `roles` en `exp`. De rest bestaat na de validatie niet meer |

6. **Tenant:** `tid` moet een gekende tenant zijn (`tenants.external_tenant_id`, provider `entra`). Onbekend: **`403 tenant-onbekend`**. Er wordt dan **niets** bewaard, ook geen auditregel.

De validatie gebruikt alleen WebCrypto. Base64url en JSON-parsing zijn formaatcode; we hergebruiken `base64urlDecode` uit `@binnenzak/license` (`packages/license/src/encoding.ts`). Geen eigen cryptografie.

### 3.2 Wat we nooit doen met het token

- Nooit loggen, nooit bewaren, nooit in een foutcode of auditregel opnemen, nooit doorsturen.
- Nooit gebruiken om Microsoft Graph aan te spreken. De API heeft **geen** Graph-rechten.

### 3.3 Autorisatie

| Endpoint | Vereiste rol | Extra |
|---|---|---|
| `POST /v1/token` | `Binnenzak.User` | Abonnement actief of in gratie (§4.1) |
| `GET /v1/tenant`, `GET /v1/seats`, `POST /v1/seats/{id}/release`, `GET /v1/audit` | `Binnenzak.Admin` | Ook toegelaten als het abonnement verlopen is: de beheerder moet de status kunnen zien |

**Tenantisolatie:** elke query naar de database bevat `tenant_id` uit het **gevalideerde token**, nooit uit het request. Een seat-ID van een andere tenant geeft `404 niet-gevonden`, net als een onbestaand ID (geen onderscheid, dus geen enumeratie).

`Binnenzak.Admin` vervangt de tabel `admins` uit architectuur §7.5. Waarom: B-13 vraagt beheer zo veel mogelijk in Entra, en zo bewaren we geen extra lijst met pseudoniemen. Wie beheerder is, beslist IT van de klant (open vraag 1).

## 4. Endpoints

De paden komen uit het issue; architectuur §7.6 gebruikt andere paden (`/v1/license/token`, `/v1/admin/...`). Het issue beslist, zoals de spec licentietoken §6 al vastlegt (`LICENSE_TOKEN_PATH = '/v1/token'` in `@binnenzak/license`). `POST /v1/tenants/onboard` en `POST /v1/billing/webhook` uit §7.6 bestaan **niet** in v1: activatie is manueel (ADR-0005 punt 6, #25).

### 4.1 `POST /v1/token`

- **Request:** `Authorization: Bearer …`, geen body of `{}`, geen queryparameters.
- **Werking:**
  1. Token valideren (§3.1), rol `Binnenzak.User`.
  2. Het **huidige abonnement** van de tenant ophalen: de rij met de laatste `starts_on` ≤ vandaag. Geen abonnement: `403 geen-abonnement`.
  3. Termijnen (`E` = einde van `ends_on`, 23:59:59 UTC; `G` = `E` + 14 d):
     - nu < `E`: `exp` = min(nu + 7 d, `E`), `graceUntil` = `exp` + 14 d, maar nooit later dan `G`;
     - `E` ≤ nu < `G`: `exp` = `E`, `graceUntil` = `G` (de token start meteen in gratie, spec licentietoken §4.4);
     - nu ≥ `G`, of `status` = `opgezegd` en nu ≥ `E`: `403 licentie-verlopen`. Er wordt dan **geen** seat bezet of bijgewerkt.
  4. **Seat:** `INSERT … ON CONFLICT (tenant_id, user_id) DO UPDATE SET last_active_on = vandaag, released_on = NULL`. Was er geen rij, of stond `released_on` ingevuld: een auditregel `seat-bezet`, met als `at` alleen de dag (`<vandaag>T00:00:00Z`, §5.2). Een gewone verlenging schrijft **geen** auditregel (geen gebruikspatronen bijhouden, ADR-0005 alternatief A).
  5. **Geen blokkering op aantal seats** (B-11, ADR-0005 punt 5). De staffelstatus (§4.3) speelt hier geen rol, en de token krijgt er geen claim voor (ADR-0013 alternatief C).
  6. Token tekenen volgens spec licentietoken §2 en §4.4: header `{ "alg": "ES256", "typ": "JWT", "kid": <actieve kid> }`, claims `iss`, `sub` (= `oid`), `tid` (= Entra-`tid`), `apps`, `tier`, `deviceMode`, `features`, `iat`, `exp`, `graceUntil`. Niets anders.
  7. **`apps` (#187, B-60):** komt ongewijzigd uit `subscriptions.apps`. Standaard is dat de bundel (`BUNDEL_APPS` in `src/bundel.ts`: `gezinsplan`, `signaleringsplan`). Een app weglaten = de waarde weglaten; die app geeft dan `readonly` met reden `app-niet-in-licentie` (spec licentietoken §3.4). Er is geen kolom per app (B-41), en de API valideert `apps` niet tegen de bundel (zachte afdwinging, ADR-0005).
- **Antwoord `200`:** exact `{ "token": "<jwt>" }` (spec licentietoken §6).
- **Fouten:** `400`, `401`, `403` (`geen-app-rol`, `tenant-onbekend`, `geen-abonnement`, `licentie-verlopen`), `413`, `415`, `429`, `503`.

### 4.2 `GET /.well-known/jwks.json`

- Geen authenticatie, geen queryparameters.
- **Antwoord `200`:** de inhoud van `packages/license/jwks.json`, byte voor byte meegebouwd (één bron, spec licentietoken §4.1). `Cache-Control: public, max-age=3600`, `Access-Control-Allow-Origin: *`.
- Bij het opstarten controleert de API dat de publieke delen van de tekensleutel (`x`, `y`, `kid`) in deze JWKS staan. Zo niet: elk `POST /v1/token` geeft `503 tijdelijk-niet-beschikbaar`, en de smoketest na de deploy faalt (§8.3).

### 4.3 `GET /v1/tenant`

- Rol `Binnenzak.Admin`. Geen queryparameters.
- **Antwoord `200`:**

```json
{
  "tenantId": "<Entra tid>",
  "provider": "entra",
  "deviceMode": "personal",
  "subscription": {
    "tier": "tot-25",
    "apps": ["gezinsplan"],
    "features": ["m365-opslag"],
    "startsOn": "2027-01-01",
    "endsOn": "2027-12-31",
    "status": "actief",
    "graceUntil": "2028-01-14",
    "tierLimit": 25
  },
  "seats": { "active": 27, "inactive": 3, "released": 1 },
  "tierStatus": "overschreden"
}
```

- `subscription` is `null` als er geen is. `status` is `actief`, `gratie`, `verlopen` of `opgezegd`, berekend zoals in §4.1. `seats` volgt de definities van §5.4.
- **Staffel (#20, B-29).** Een vaste tabel in de code (`src/tiers.ts`): `tot-25` → 25, `tot-100` → 100, `tot-500` → 500.
  - `subscription.tierLimit`: de grens, of `null` voor een staffel buiten die tabel (bv. een pilot).
  - `tierStatus`, berekend uit `seats.active` en de grens: `binnen` als actief ≤ grens; `zwaar-overschreden` als `actief × 4 ≥ grens × 5` (+25%, bv. 32 bij 25); anders `overschreden`. Een staffel buiten de tabel geeft `onbekend`. Zonder abonnement is `tierStatus` `null`.
  - "Actief" is exact de status `actief` van §5.4, met een UTC-dag. Eén regel voor deze telling, voor `GET /v1/seats` en voor §4.7 (test SL7).
  - De status is **alleen informatie**. Niemand wordt geblokkeerd (B-11, ADR-0005 punt 5): `POST /v1/token` kijkt er niet naar (tests NB1–NB3).
  - **De staffel telt per (tenant, gebruiker), ongeacht de app** (#187, B-60). Een seat is uniek per `(tenant_id, user_id)`, en het verzoek van elke app is identiek (geen body, geen query, dezelfde app-registratie): de API kan niet zien vanuit welke app een token gevraagd wordt. Wie Gezinsplan en het Signaleringsplan gebruikt, telt één keer.

### 4.4 `GET /v1/seats`

- Rol `Binnenzak.Admin`. Queryparameters: `limit` (geheel getal 1–500, standaard 100), `cursor` (ondoorzichtig, `^[A-Za-z0-9_-]{1,64}$`). Beide optioneel.
- **Antwoord `200`:**

```json
{
  "seats": [
    {
      "id": "s_3q1Yk9…",
      "userId": "<Entra oid>",
      "assignedOn": "2027-01-04",
      "lastActiveOn": "2027-02-10",
      "status": "actief"
    }
  ],
  "nextCursor": null
}
```

- `userId` is de `oid`. De browser van de beheerder zoekt daarmee zelf de naam op via Graph (ADR-0005, #25). De API doet dat nooit.
- `status`: `actief`, `inactief` (vanaf dag 31 zonder activiteit, §5.4) of `vrijgegeven`. Volgorde: `id` oplopend, stabiel voor de cursor.

### 4.5 `POST /v1/seats/{id}/release`

- Rol `Binnenzak.Admin`. `id` moet `^s_[A-Za-z0-9_-]{22}$` zijn, anders `400 ongeldig-verzoek`. Geen body of `{}`.
- Zet `released_on` = vandaag, schrijft een auditregel `seat-vrijgegeven` met de `oid` van de beheerder als actor. **Idempotent:** een al vrijgegeven seat geeft `200` met dezelfde seat, zonder nieuwe auditregel.
- Antwoord `200`: één seat-object zoals in §4.4.
- Vrijgeven blokkeert de gebruiker **niet**: wie zich later opnieuw aanmeldt, bezet opnieuw een seat (§4.1, stap 4). Toegang intrekken gebeurt in Entra (architectuur §7.4).

### 4.6 `GET /v1/audit`

- Rol `Binnenzak.Admin`. Queryparameters: `limit` (1–200, standaard 50), `cursor` (zoals in §4.4).
- **Antwoord `200`:**

```json
{
  "entries": [
    {
      "id": "a_Q2x9vR0mT1kP7sB4nW8yZe",
      "at": "2027-02-10T09:14:00Z",
      "actorUserId": "<oid van de beheerder of null voor het systeem>",
      "action": "seat-vrijgegeven",
      "seatId": "s_3q1Yk9…",
      "subjectUserId": "<oid van de seat>"
    }
  ],
  "nextCursor": null
}
```

- Nieuwste eerst. `at`: voor `seat-bezet` alleen de dag (`T00:00:00Z`, §5.2); voor de andere acties afgerond op de minuut.
- **Volgorde (#20):** `at` aflopend, en binnen dezelfde `at` op `sort_key` aflopend: 16 random bytes in base64url, gezet bij de insert (§5.1). Een `seat-bezet` staat dus altijd onderaan de dag, na alle regels op de minuut, en regels met dezelfde `at` staan in een willekeurige volgorde.
- **ID:** `a_` + `sort_key` (`^a_[A-Za-z0-9_-]{22}$`). Geen ordinale waarde: niets in het antwoord loopt op met de volgorde van de inserts.
- **Cursor:** `<JJJJMMDDHHmm>_<sort_key>` van de laatste regel (35 tekens, binnen `^[A-Za-z0-9_-]{1,64}$`). Een cursor met een andere vorm, een tijdstip dat niet bestaat, of een oude numerieke cursor van vóór #20, geeft `400 ongeldig-verzoek`. Dat laatste is aanvaard: cursors leven kort en er bestond nog geen client (#25).

### 4.7 `GET /v1/intern/staffels` (intern, voor de meldingsdienst)

ADR-0013 punt 2, B-27. Server naar server: de meldingsdienst ([#101](https://github.com/TimVanOnckelen/binnenzak/issues/101)) haalt dit dagelijks op. De API verstuurt zelf niets.

- **Authenticatie:** `Authorization: Bearer <dienstsleutel>`, **geen** Entra-token. De sleutel is het secret `MELDINGEN_DIENSTSLEUTEL` (§9): 32 random bytes in base64url (43 tekens), niet gelijk aan `LOG_PEPPER`.
  - Vergelijking zonder eigen cryptografie: HMAC-SHA-256 (WebCrypto) onder `LOG_PEPPER` met het domeinvoorvoegsel `dienst:`, van de aangeboden sleutel en van de geconfigureerde. Daarna een vergelijking van de twee digests van 32 bytes in constante tijd. Alleen de HMAC blijft in het geheugen.
  - Geen, kapotte of verkeerde sleutel, en ook een Entra-token: `401 ongeldig-sso-token` (dezelfde code als in §3, zodat de clientlogica niet verandert). Omgekeerd geeft de dienstsleutel op een Entra-endpoint `401`, want het is geen JWT.
  - Secret niet gezet of ongeldig: **alleen dit endpoint** geeft `503 tijdelijk-niet-beschikbaar`; de rest van de API werkt door. Bij een ongeldige waarde één logregel `{ "t", "cfg": "MELDINGEN_DIENSTSLEUTEL" }`; niet gezet is normaal tot #101 live gaat en geeft geen log.
- **Transport:** een request met een `Origin`-header, en elke preflight, krijgt `403 origin-niet-toegelaten` zonder CORS-headers, ook voor de eigen app-origins.
- **Queryparameters:** `limit` (1–500, standaard 100), `cursor` (de laatste `tenantRef` van de vorige pagina, `^t_[A-Za-z0-9_-]{22}$`). Een andere parameter of een ongeldige cursor: `400`.
- **Rate limiting:** laag 1 (IP) geldt. Laag 2 na de sleutelcontrole: hoogstens **60 per uur per sleutel**, bucket `intern:` + HMAC(`LOG_PEPPER`, de sleutelreferentie).
- **Antwoord `200`:**

```json
{
  "date": "2027-03-15",
  "tenants": [
    { "tenantRef": "t_3q1Yk9…", "tier": "tot-25", "tierLimit": 25, "active": 27, "tierStatus": "overschreden" }
  ],
  "nextCursor": null
}
```

- **Precies deze sleutels** (test IN1, het contract voor #101). Nooit `oid`'s, de Entra-`tid`, seat-ID's of auditregels. `tenantRef` is de interne `tenants.id` (random), niet de Entra-`tid`: de meldingsdienst kent de Entra-tenant van een klant niet. `date` is de UTC-dag van de telling. `tier`, `tierLimit`, `active` en `tierStatus` volgen exact §4.3.
- **Welke tenants:** alleen tenants met een huidig abonnement (de rij met de laatste `starts_on` ≤ vandaag, zoals §4.1) waarvan de status niet `verlopen` is (§4.3). Een tenant in gratie of met een opgezegd maar nog lopend abonnement staat erin. Gesorteerd op `tenantRef`; een pagina kan korter zijn dan `limit` als er verlopen tenants tussen zaten, `nextCursor` volgt de gelezen rijen.
- **Isolatie:** de enige query die over tenants heen leest om iets naar buiten te geven (`tierAggregates` in de repository). Een aparte functie, nooit gebruikt in een beheer-endpoint. Elke tenant telt alleen de eigen seats (test IN8).
- **Impact van een gelekte sleutel:** de staffel en het aantal actieve gebruikers van **alle** tenants, met hun interne ID's, zonder ID's of gegevens per persoon (aanvaard in ADR-0013). Rotatie is manueel (README van de API).

## 5. Datamodel

SQLite-dialect (Bunny Database is SQLite-compatibel, open vraag 3). Alle datums als `TEXT` in ISO 8601 UTC. Elke tabel heeft `STRICT`.

### 5.1 Tabellen

```sql
CREATE TABLE tenants (
  id                  TEXT PRIMARY KEY,               -- intern, 't_' + 22 tekens base64url (random)
  provider            TEXT NOT NULL CHECK (provider IN ('entra')),
  external_tenant_id  TEXT NOT NULL,                  -- Entra tid (GUID, kleine letters)
  device_mode         TEXT NOT NULL DEFAULT 'personal' CHECK (device_mode IN ('personal', 'shared')),
  created_on          TEXT NOT NULL,                  -- JJJJ-MM-DD
  contract_ended_on   TEXT,                           -- JJJJ-MM-DD of NULL
  UNIQUE (provider, external_tenant_id)
) STRICT;

CREATE TABLE subscriptions (
  id           TEXT PRIMARY KEY,                       -- 'sub_' + random
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tier         TEXT NOT NULL,                          -- ^[a-z0-9-]{1,32}$
  apps         TEXT NOT NULL,                          -- JSON-array van ^[a-z0-9-]{1,32}$, max 32
  features     TEXT NOT NULL,                          -- JSON-array van ^[a-z0-9-]{1,32}$, max 64
  starts_on    TEXT NOT NULL,
  ends_on      TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('actief', 'opgezegd')),
  invoice_ref  TEXT,                                   -- ^[A-Z0-9-]{1,32}$, ons factuurnummer, geen vrije tekst
  CHECK (ends_on >= starts_on)
) STRICT;

CREATE TABLE seats (
  id              TEXT PRIMARY KEY,                    -- 's_' + 22 tekens base64url (random, geen afgeleide van oid)
  tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL,                       -- Entra oid (GUID, kleine letters)
  assigned_on     TEXT NOT NULL,                       -- JJJJ-MM-DD
  last_active_on  TEXT NOT NULL,                       -- JJJJ-MM-DD (dag, geen tijdstip: dataminimalisatie)
  released_on     TEXT,                                -- JJJJ-MM-DD of NULL
  UNIQUE (tenant_id, user_id)
) STRICT;
CREATE INDEX seats_last_active ON seats (last_active_on);

CREATE TABLE audit_log (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  at               TEXT NOT NULL,                      -- ISO 8601; seat-bezet: alleen de dag (T00:00:00Z), andere acties: op de minuut
  actor_user_id    TEXT,                               -- oid of NULL (systeem)
  action           TEXT NOT NULL CHECK (action IN ('seat-bezet', 'seat-vrijgegeven', 'seat-verwijderd')),
  seat_id          TEXT,
  subject_user_id  TEXT,                               -- oid van de seat
  sort_key         TEXT                                -- migratie v2 (#20): 16 random bytes, base64url (22 tekens)
) STRICT;
CREATE INDEX audit_tenant_id ON audit_log (tenant_id, id);
CREATE INDEX audit_tenant_at ON audit_log (tenant_id, at, sort_key);    -- migratie v2

CREATE TABLE rate_limits (
  bucket        TEXT NOT NULL,                         -- bv. 'token:' + tenants.id + ':' + oid
  window_start  INTEGER NOT NULL,                      -- unix-tijd, begin van het venster
  count         INTEGER NOT NULL,
  PRIMARY KEY (bucket, window_start)
) STRICT;

CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
) STRICT;
```

`sort_key` komt bij een bestaande tabel met `ALTER TABLE … ADD COLUMN` (alleen additief, T11). De code zet de sleutel bij elke insert met `crypto.getRandomValues`. Regels zonder sleutel (van vóór v2, of geschreven door oudere code na een rollback) vult de code aan: bij het lezen van de audit van die tenant (in dezelfde transactie) en bij de opruiming (§5.5). Niet in de SQL van de migratie: een migratie wijzigt geen gegevens, en het is niet zeker dat Bunny Database `randomblob` kent (open vraag 3).

Elke `user_id`, `actor_user_id` en `subject_user_id` moet in de code door dezelfde GUID-controle als `oid` (§3.1). Een GUID kan geen `@`, spatie of letter buiten `a–f` bevatten: zo kan er technisch geen naam of e-mailadres in die kolommen.

### 5.2 Wat er bewust niet in staat

- **Geen naam van de organisatie, geen facturatieadres, btw-nummer of contactpersoon.** Architectuur §7.5 noemt die wel. Ze zijn nodig voor facturatie, niet voor licenties, en horen in de boekhouding (leverancier "Facturatie en mail" in het register, nog te kiezen). Zo bevat deze database **geen enkele naam**, wat de test in §10 eenvoudig en hard maakt. De koppeling gebeurt via `invoice_ref`.
- Geen IP-adressen, user-agents, tijdstippen van aanmelding (alleen de dag), tokens of claims buiten `tid` en `oid`. Concreet: `seat-bezet` (een aanmelding) staat in `audit_log` met `at` = `<dag>T00:00:00Z`; andere acties (`seat-vrijgegeven` door een beheerder, `seat-verwijderd` door het systeem) zijn geen aanmelding en staan op de minuut (#96).
- **Volgorde van de audit (opgelost in #20, gemeld in #96):** `GET /v1/audit` sorteerde op de oplopende `id`, waardoor een `seat-bezet` tussen de vrijgaves op de minuut van dezelfde dag stond. Nu sorteert de API op (`at`, `sort_key`) met een random `sort_key` (§4.6), en is het publieke ID die sleutel. Een `seat-bezet` staat zo altijd onderaan de dag, en er staat nergens nog een ordinale waarde in het antwoord of de cursor.
  - **Bewuste afwijking** van de letterlijke vraag "(`at`, `id`)": met de autoincrement-`id` in het ID en de cursor zou een beheerder nog altijd uit de volgorde van de ID's afleiden dat een `seat-bezet` tussen twee vrijgaves viel. Sorteren alleen dicht het lek dus niet.
  - De autoincrement-kolom `id` blijft in de tabel (additief, T11), maar komt nergens meer naar buiten.
- Geen tabel `admins` (§3.3).

### 5.3 Bewaartermijnen

| Gegeven | Termijn | Hoe |
|---|---|---|
| Seat | Verwijderd **90 dagen** na `last_active_on` (architectuur §7.5), ook als ze vrijgegeven was. Auditregel `seat-verwijderd` (actor `NULL`) | Opruimtaak §5.5 |
| Auditregel | **13 maanden** na `at` (open vraag 2) | Opruimtaak |
| Rate-limitteller | Verwijderd na 1 uur | Opruimtaak |
| Tenant en abonnementen | Na het einde van het contract (`contract_ended_on` + 30 dagen), met `ON DELETE CASCADE` | Manueel via het interne script (#25), niet automatisch in #18 |

### 5.4 Afgeleide status van een seat

- `vrijgegeven`: `released_on` is ingevuld en ≥ `last_active_on`;
- anders `inactief`: `last_active_on` < vandaag − 30 dagen (ADR-0005 punt 4). Een seat is dus nog `actief` op dag 30 na de laatste aanmelding, en komt vrij op **dag 31** (B-28). De simulator `docs/seats.html` volgt dezelfde regel (test SL8);
- anders `actief`.

Tellen gebeurt bij het lezen. Er is geen achtergrondtaak die seats "vrijzet". "Vandaag" is de **UTC-dag**: in België valt een seat dus rond 01:00 of 02:00 uit de telling, niet om middernacht. Dat is aanvaard (bouwplan #20) en geldt voor elke telling (§4.3, §4.4, §4.7).

### 5.5 Opruimen en migraties zonder cron en zonder CI-toegang

- **Migraties** zitten in de code (`src/db/migrations.ts`, genummerd en alleen **additief**: nieuwe tabellen, kolommen of indexen). Bij het eerste request van een isolate past de API ontbrekende migraties toe in een transactie, idempotent via `schema_migrations`. Een migratie die kolommen verwijdert of hernoemt, is verboden zolang de vorige versie nog terug moet kunnen (§8.2). Zo heeft CI **nooit** databasegegevens nodig.
- **Opruimen:** hoogstens één keer per uur per isolate, na een succesvol antwoord, voert de API de verwijderingen van §5.3 uit (`DELETE … WHERE last_active_on < ?` enz.), en vult ze hoogstens 500 ontbrekende `sort_key`'s aan (§5.1). Er is geen cron nodig.
- **Gelijktijdige migraties:** binnen de transactie van een migratie kijkt de API opnieuw of de versie al in `schema_migrations` staat. Zo botsen twee isolates die tegelijk starten niet op `ALTER TABLE … ADD COLUMN`, dat geen `IF NOT EXISTS` kent. Gevolg: zonder enig verkeer gebeurt er geen opruiming, maar zonder verkeer komen er ook geen gegevens bij (aanvaard).

## 6. Foutcodes

| HTTP | `code` | Wanneer |
|---|---|---|
| 400 | `ongeldig-verzoek` | Onbekend veld, onbekende/dubbele/ongeldige queryparameter, ongeldig pad-ID, body die niet leeg of `{}` is |
| 401 | `ongeldig-sso-token` | Geen, kapot, vervalst, verlopen token; verkeerde `iss`, `aud`, `ver`, `scp` of header. Op §4.7: geen of een verkeerde dienstsleutel |
| 403 | `geen-app-rol` | Geldig token zonder de vereiste rol |
| 403 | `tenant-onbekend` | `tid` niet gekend |
| 403 | `geen-abonnement` | Tenant zonder abonnement |
| 403 | `licentie-verlopen` | Na `graceUntil` of opgezegd en voorbij het einde |
| 403 | `origin-niet-toegelaten` | Preflight of request met een niet-toegelaten `Origin`; op §4.7 elke preflight en elke `Origin` |
| 404 | `niet-gevonden` | Onbekend pad, of seat niet in deze tenant |
| 405 | `methode-niet-toegelaten` | Bekend pad, verkeerde methode |
| 413 | `te-groot` | Body > 2 KB of URL > 2 KB |
| 415 | `verkeerd-type` | Body zonder `application/json` |
| 429 | `te-veel-verzoeken` | Rate limit (§7.2), met `Retry-After` in seconden |
| 431 | `te-groot` | `Authorization` > 8 KB |
| 500 | `interne-fout` | Onverwacht. Nooit details |
| 503 | `tijdelijk-niet-beschikbaar` | JWKS van Microsoft niet bereikbaar, database niet bereikbaar, tekensleutel niet in de JWKS; op §4.7 ook een dienstsleutel die niet (geldig) geconfigureerd is |

`401` krijgt `WWW-Authenticate: Bearer`. De client (`@binnenzak/license`) behandelt 401/403 als `server-weigert` en houdt de gecachete token (spec licentietoken §8): niemand wordt midden in het werk buitengesloten.

## 7. Beveiliging en privacy

### 7.1 Logging

- Eén logregel per request, als JSON: `{ "t": <unix s>, "m": "POST", "r": "/v1/seats/{id}/release", "s": 200, "ms": 41, "tr": "<tenantRef>" }`.
  - `r` is het **routesjabloon**, nooit het echte pad (geen seat-ID's in logs). Onbekend pad: `"r": "?"`.
  - `tr` = de eerste 12 hexadecimale tekens van HMAC-SHA-256(`tenants.id`, `LOG_PEPPER`), of afwezig vóór de tenantcontrole. In de code met het voorvoegsel `log:` vóór het ID (domeinscheiding: dezelfde pepper dient ook voor de rate limiting).
  - Bij een onverwachte fout (500, of 503 door de database) komt er een sleutel `e` bij met alleen het type (`e.name`). Een ontbrekende configuratie geeft één regel `{ "t", "cfg": <naam> }` (§9).
  - Het interne endpoint (§4.7) logt als `"r": "/v1/intern/staffels"`, **zonder** `tr`: het antwoord gaat over meerdere tenants. De interne tenant-ID's uit het antwoord komen niet in de log.
- **Nooit:** headers, `Authorization`, de dienstsleutel, body, queryparameters, IP-adres, user-agent, `oid`, Entra-`tid`, claims, foutdetails van derden. Een uitzondering (exception) logt alleen het type (`e.name`), niet de boodschap.
- Logging van de Pull Zone voor `api.binnenzak.be` staat **uit**, zoals voor de app (B-23). Wat Edge Scripting zelf logt (en waar, hoe lang) is Q-03 vraag 4: zolang dat niet beantwoord is, gaat de API niet live (§8.1).

### 7.2 Rate limiting

Twee lagen, zonder nieuwe leverancier:
1. **Vóór de tokenvalidatie,** per isolate in het geheugen: hoogstens 30 requests per minuut per sleutel = HMAC(IP, `LOG_PEPPER`), nooit bewaard of gelogd. Dat is zwak (elke isolate telt apart), maar beschermt de dure stappen (JWKS ophalen, RSA-verificatie) tegen een eenvoudige flood. Hoogstens 10.000 tellers per isolate; daarboven verdwijnt de minst recent gebruikte teller (LRU), nooit alle tellers tegelijk (#96). Restrisico: meer dan 10.000 IP's per minuut kunnen tellers verdringen; laag 2 blijft gelden.
2. **Na de tokenvalidatie,** in `rate_limits`: `POST /v1/token` hoogstens **20 per uur per (tenant, oid)**, de beheer-endpoints samen hoogstens **300 per uur per (tenant, oid)**, het interne endpoint hoogstens **60 per uur per dienstsleutel** (bucket `intern:`, §4.7). Vaste vensters van een uur. De bucket is `token:` of `admin:` gevolgd door een HMAC van (tenant, oid) met `LOG_PEPPER`, zodat deze tabel geen tweede leesbare kopie van de `oid` bevat.

Uitwerking (#18): het IP komt uit de header die Bunny aan de rand zet (`CDN-ClientIP`, te bevestigen bij Bunny), nooit uit `X-Forwarded-For`. Zonder IP geldt laag 1 niet: een gedeelde teller zou één aanvaller toelaten iedereen buiten te sluiten.

Bunny Shield (WAF, rate limiting aan de rand) is een alternatief, maar is een ander product waarvan E3 niet aangetoond is. Niet in v1.

### 7.3 Tekensleutel

- ES256 (ECDSA P-256), handtekening in P1363 (64 bytes), via `crypto.subtle.sign` (WebCrypto geeft P1363 standaard).
- De privésleutel is een JWK in het secret `LICENSE_SIGNING_JWK` van het Edge Script, en wordt bij het laden geïmporteerd als **niet-exporteerbaar**. Hij komt nooit in de repo, nooit in CI, nooit in een log.
- Aanmaken met `services/license-api/scripts/sleutel-maken.mjs` (WebCrypto, `generateKey`, lokaal op de machine van de beheerder). Het script schrijft de publieke JWK naar stdout (voor `packages/license/jwks.json`) en de privé-JWK naar een bestand met rechten `0600`, dat na het invullen van het secret gewist wordt. Rotatie: spec licentietoken §4.3.

### 7.4 Overige

- **Geen inhoud** (ADR-0001): de requests hebben geen body; §2 weigert alles wat erop lijkt.
- **Geen Graph-rechten** aan de serverkant. De API haalt alleen de publieke JWKS van Microsoft op.
- **Geen eigen cryptografie:** RSA-verificatie, ECDSA-tekenen, HMAC en random-ID's allemaal via WebCrypto (`crypto.getRandomValues` voor ID's, 16 bytes).
- **SQL:** alleen geparametriseerde queries. Geen stringconcatenatie met invoer.
- **Geen nieuwe runtime-dependency** als de client van Bunny Database het toelaat (open vraag 3). Is er een client-bibliotheek nodig, dan motiveert de PR ze (licentie, onderhouden, geen telemetrie, geen netwerk buiten de database).
- **Netwerk vanuit de API:** alleen `login.microsoftonline.com` (JWKS) en de database. Geen ander domein. Het interne endpoint (§4.7) is inkomend: de meldingsdienst haalt op, de API verstuurt niets en kent geen mailprovider (ADR-0013 punt 1).

## 8. Deployment

### 8.1 Poort voor de livegang

De workflow `.github/workflows/deploy-license-api.yml` deployt alleen als:
- de ref `refs/heads/main` is (en de environment `license-api-production` is beperkt tot `main`, zoals bij de app);
  - vóór elke stap die de deploysleutel ziet, controleert de workflow via de GitHub-API (`GITHUB_TOKEN`, `actions: read`) dat die environment exact één branch-policy heeft: de branch `main` (geen patroon, geen tag, niet "alle beschermde branches"); anders stopt hij (`scripts/controleer-environment.mjs`, #96). Dat is een tripwire tegen een verkeerde instelling, geen grens: de job heeft de environment dan al, en een branch kan de stap via `workflow_dispatch` weghalen. De grens is de environmentregel zelf. Of de deploysleutel een environment-secret is (en geen repo-secret), kan `GITHUB_TOKEN` niet lezen: dat blijft een manuele controle;
- de repo-variabele `LICENTIE_API_LIVEGANG_KLAAR` exact `ja` is. De PO zet die pas als Bunny schriftelijk en positief geantwoord heeft op **alle** vragen van Q-03: 1 (entiteiten en toegang buiten de EU/EER), 2 (controlerende aandeelhouder buiten de EU/EER), 3 (Edge Scripting en Database in de EU/EER), 4 (logs) en 5 (subverwerkers), en het register voor Bunny **E1 tot en met E5** als ✅ toont, inclusief een contract en verwerkersovereenkomst onder EU-recht (E5). De API verwerkt licentiegegevens (tenant-ID's, pseudonieme `oid`'s), dus een uitzondering kan niet (ADR-0010 regel 3) en de volledige toets geldt (ADR-0010 regel 1 en 2).

Tot dan draaien de tests en de build in `ci.yml`, maar gaat er niets naar Bunny.

### 8.2 Deploy en rollback

- **Deploy** (push op `main` met wijzigingen in `services/license-api/**` of `packages/license/**`, of `workflow_dispatch`): `npm ci`, lint, tests, privacy-guard, build van één ESM-bundel (`vite build --ssr`, geen nieuwe dependency), upload van de bundel naar het Edge Script, en de smoketest (§8.3). Faalt de smoketest, dan deployt de workflow meteen de vorige gedeployde commit opnieuw (automatische rollback) en faalt hij rood.
- **Rollback** (`workflow_dispatch` met input `commit`): de commit moet een **strikte** voorouder van `origin/main` zijn (`git merge-base --is-ancestor`, en niet de huidige `main` zelf), anders stopt de workflow. Daarnaast moet de commit **ooit geslaagd gedeployd** zijn: er moet een deployment-record bestaan (GitHub Deployments, environment `license-api-production`, task `license-api-upload`, ref `main`, `payload.commit` = die commit) met minstens één status `success` (`scripts/controleer-rollback-doel.mjs`, #96). Dat record maakt de workflow zelf bij elke deploy, met de echt gedeployde commit (niet `github.sha`, want de automatische deployment van de environment-job draagt altijd de HEAD van `main`), en zet het pas na de smoketest op `success`; bij een fout op `failure`. Ref `main` en niet de SHA: de environment is beperkt tot de branch `main`, en een SHA als ref valt niet onder die regel (kans op een 422 die elke deploy blokkeert). Het veld `sha` van het record is daarom de HEAD van `main`, en alleen `payload.commit` telt. Vóór de livegang gaat de job `record-test` (workflow_dispatch met `recordtest`) dat na zonder deploy en zonder secrets; het manueel bootstrappen van een record staat in de README van de API. Zolang er niets gedeployd is, is er dus geen rollback mogelijk. Een vals record kan alleen wie schrijfrechten op de repo heeft, en opent dan nog alleen een strikte voorouder van `main`: defense-in-depth, geen grens. Hij bouwt en deployt die commit, met dezelfde smoketest. `npm audit` blokkeert een rollback op de productie-dependencies (`--omit=dev --audit-level=high`, zoals een gewone deploy) en op elke malware-advisory, ook in een dev-dependency (`scripts/audit-rollback.mjs`). Alleen een gewone critical in een dev-dependency geeft bij een rollback een waarschuwing in plaats van een stop: de audit gebruikt de advisory-database van vandaag, en zo'n advisory mag de rollback bij een incident niet tegenhouden. Er is geen garantie dat de gekozen commit vroeger door de deploy-audit liep (het `paths`-filter, of een commit van vóór de livegangpoort), dus de rollback-audit steunt daar niet op.
- Omdat migraties alleen additief zijn (§5.5), werkt oudere code met het nieuwere schema. Een rollback raakt de database niet.
- **Secrets in CI:** alleen wat nodig is om de code te uploaden (een deploysleutel voor het script als Bunny die heeft, open vraag 4). **Nooit** de databasegegevens, nooit `LICENSE_SIGNING_JWK`, nooit `LOG_PEPPER`. Die staan alleen als secret in het Edge Script, manueel ingesteld.
- Werkt de deploysleutel alleen als account-API-sleutel van Bunny, dan is dat een wijziging van de uitzondering voor GitHub in het register ("de deploy-secrets zijn beperkt tot de upload") en beslist een mens (open vraag 4).

### 8.3 Smoketest na de deploy

Tegen `https://api.binnenzak.be` (of de URL in repo-variabele `LICENSE_API_URL`):
1. `GET /.well-known/jwks.json` is byte voor byte gelijk aan `packages/license/jwks.json`;
2. `POST /v1/token` zonder `Authorization` geeft `401 ongeldig-sso-token`;
3. `POST /v1/token` met body `{"x":1}` geeft `400 ongeldig-verzoek`;
4. `GET /v1/seats?extra=1` zonder token geeft `400` of `401` (nooit `200`), en een preflight van een vreemde origin geeft `403`;
5. de antwoordheaders bevatten `Cache-Control: no-store` (behalve de JWKS) en geen `Access-Control-Allow-Origin: *` op `/v1/*`;
6. `GET /v1/intern/staffels` zonder sleutel geeft `401` (of `503` zolang het secret niet gezet is), nooit `200`; met een `Origin` geeft het `403` zonder CORS-headers.

De smoketest heeft geen geldig Entra-token nodig en raakt dus geen gegevens.

## 9. Configuratie (secrets en variabelen van het Edge Script)

| Naam | Soort | Inhoud |
|---|---|---|
| `ENTRA_AUDIENCE` | variabele | Client-ID van onze app-registratie |
| `ALLOWED_ORIGINS` | variabele | Kommagescheiden exacte origins |
| `LICENSE_SIGNING_JWK` | secret | Privé-JWK (ES256) met `kid` |
| `LOG_PEPPER` | secret | 32 random bytes, base64url |
| `DATABASE_URL`, `DATABASE_TOKEN` | secret | Verbinding met Bunny Database (vorm hangt af van open vraag 3) |
| `MELDINGEN_DIENSTSLEUTEL` | secret, **optioneel** | 32 random bytes, base64url, niet gelijk aan `LOG_PEPPER`. Ook als secret in de meldingsdienst (#101). Blijft leeg tot de meldingsdienst live gaat |

Ontbreekt er één, of is ze ongeldig: elk request `503`, en een logregel met alleen de naam van de ontbrekende variabele. Uitzondering: `MELDINGEN_DIENSTSLEUTEL` is alleen voor §4.7 nodig. Ontbreekt ze of is ze ongeldig, dan geeft alleen dat endpoint `503` (fail closed voor die route).

## 10. Testgevallen

Vitest, in `services/license-api/src/**/*.test.ts`. De database is in de tests `node:sqlite` (ingebouwd in Node 22, geen nieuwe dependency) achter dezelfde interface als de productieclient. Entra-tokens maken de tests zelf met een RSA-sleutel uit WebCrypto en een nep-JWKS; de klok is injecteerbaar.

### 10.1 Strikte validatie (acceptatiecriterium "extra velden")

| # | Request | Verwacht |
|---|---|---|
| S1 | `POST /v1/token`, geen body, geldig token | 200 |
| S2 | idem met body `{}` | 200 |
| S3 | body `{"x":1}`, `{"token":"…"}`, `[]`, `null`, `"{}"`, `{} {}` | 400 `ongeldig-verzoek` |
| S4 | body `{"plan": "…"}` met inhoud van een plan (fixture uit `@binnenzak/core`) | 400, en de logregel bevat geen enkel stuk van die body |
| S5 | body van 2049 bytes | 413, body niet geparsed |
| S6 | body met `Content-Type: text/plain` | 415 |
| S7 | `GET /v1/tenant?x=1`, `GET /v1/seats?limit=10&limit=20`, `?limit=0`, `?limit=501`, `?cursor=<65 tekens>` | 400 |
| S8 | `POST /v1/seats/abc/release`, en met een ID van 23 tekens | 400 |
| S9 | `POST /v1/seats/{id}/release` met body `{"reason":"…"}` | 400, seat ongewijzigd, geen auditregel |
| S10 | `Authorization` van 8193 bytes | 431 |
| S11 | Elk request-schema in `openapi.yaml` heeft `additionalProperties: false`, en elke parameterlijst is volledig (test die de YAML leest) | slaagt |
| S12 | Elke route in de code staat in `openapi.yaml` en omgekeerd, met dezelfde methodes | slaagt |
| S13 | Elk `200`-antwoord in de tests valideert tegen het antwoordschema uit `openapi.yaml` (ajv, al een devDependency) | slaagt |

### 10.2 Validatie van het Entra-token (acceptatiecriterium "issuer, audience, tenant en app-rol")

| # | Token | Verwacht |
|---|---|---|
| E1 | Geldig, rol `Binnenzak.User`, gekende tenant | 200 |
| E2 | `iss` met een andere `tid` dan de claim `tid` | 401 |
| E3 | `iss` in v1-formaat (`https://sts.windows.net/<tid>/`) | 401 |
| E4 | `aud` = Graph (`https://graph.microsoft.com` en `00000003-…`) | 401, en geen logregel met het token |
| E5 | `aud` als array, of een andere client-ID | 401 |
| E6 | `ver` = `1.0` | 401 |
| E7 | Geen `scp` (app-only token), of `scp` zonder `license.read` | 401 |
| E8 | Geldig, maar zonder `roles`, of met alleen `Binnenzak.Admin` op `/v1/token` | 403 `geen-app-rol` |
| E9 | Geldig, `Binnenzak.User` op `/v1/seats` | 403 `geen-app-rol` |
| E10 | Geldig, onbekende `tid` | 403 `tenant-onbekend`, geen enkele rij geschreven |
| E11 | Verlopen (`exp` = nu − 301 s), `nbf` = nu + 301 s | 401 |
| E12 | `exp` = nu − 299 s (binnen de klokmarge) | 200 |
| E13 | `alg: none`, `alg: HS256` (met de publieke sleutel als geheim), `alg: ES256` | 401 |
| E14 | Header met `jku`, `jwk`, `x5u`, `x5c`, `crit` of `nonce` | 401 |
| E15 | Handtekening van een andere RSA-sleutel met dezelfde `kid` | 401 |
| E16 | Onbekende `kid`: JWKS wordt één keer opnieuw opgehaald; tweede onbekende `kid` binnen 5 minuten haalt niet opnieuw op | 401, één fetch |
| E17 | JWKS van Microsoft niet bereikbaar, lege cache | 503 |
| E18 | `oid` of `tid` geen GUID (bv. een e-mailadres) | 401 |
| E19 | RSA-sleutel van 1024 bits in de JWKS | 401 |
| E20 | `azp` ontbreekt, is een andere client-ID (consent-phishing), een array of geen string; of alleen `appid` met onze client-ID | 401, niets geschreven |

### 10.3 Geen namen of e-mailadressen (acceptatiecriterium "database")

| # | Test | Verwacht |
|---|---|---|
| P1 | Volledige stroom (token, seats, vrijgeven, audit, opruimen) met Entra-tokens die `name`, `preferred_username`, `upn`, `email`, `given_name`, `family_name`, `unique_name` en `ipaddr` bevatten met herkenbare waarden. Daarna **elke cel van elke tabel** doorzoeken | Geen enkele van die waarden, geen `@` in eender welke cel |
| P2 | Het schema (via `PRAGMA table_info`) bevat geen kolom met `name`, `naam`, `mail`, `email`, `upn`, `ip`, `address`, `adres`, `phone`, `telefoon` | slaagt |
| P3 | Alle logregels uit P1 opvangen: geen token, geen `oid`, geen Entra-`tid`, geen seat-ID, geen claimwaarde, alleen de sleutels `t`, `m`, `r`, `s`, `ms`, `tr` | slaagt |
| P4 | De validator geeft een object met precies `tid`, `oid`, `roles`, `exp` terug | slaagt |
| P5 | Elke kolom `user_id`, `actor_user_id`, `subject_user_id` weigert in de repository-laag een waarde die geen GUID is | gooit fout |

### 10.4 Licentietoken en abonnement

| # | Situatie | Verwacht |
|---|---|---|
| L1 | Actief abonnement, einde ver weg | `exp` = `iat` + 7 d, `graceUntil` = `exp` + 14 d |
| L2 | Einde over 3 dagen | `exp` = einde, `graceUntil` = einde + 14 d |
| L3 | Einde 5 dagen geleden | `exp` = einde, `graceUntil` = einde + 14 d |
| L4 | Einde 14 dagen + 1 s geleden | 403 `licentie-verlopen`, seat niet aangeraakt |
| L5 | Geen abonnement | 403 `geen-abonnement` |
| L6 | De token van de API slaagt voor `verifyLicenseToken` van `@binnenzak/license` met dezelfde JWKS (round trip met een testsleutel) | claims kloppen, `sub` = `oid` |
| L7 | Header precies `{alg, typ, kid}`, handtekening 64 bytes | slaagt |
| L8 | `deviceMode` van de tenant `shared` | claim `shared` |
| L9 | Tekensleutel waarvan de `kid` of `x`/`y` niet in de JWKS staat | 503 |

### 10.5 Seats, isolatie en bewaartermijnen

| # | Situatie | Verwacht |
|---|---|---|
| T1 | Eerste aanmelding | seat met `assigned_on` = `last_active_on` = vandaag, auditregel `seat-bezet` met `at` = vandaag `T00:00:00Z` (geen uur of minuut) |
| T2 | Tweede aanmelding dezelfde dag of later | `last_active_on` bijgewerkt, **geen** nieuwe auditregel |
| T3 | Aanmelding na vrijgeven | `released_on` = NULL, auditregel `seat-bezet` |
| T4 | Statussen op dag 30 en 31 na `last_active_on` | `actief`, dan `inactief` |
| T5 | Seat met `last_active_on` 90 dagen geleden / 91 dagen | blijft / verwijderd door de opruiming, auditregel `seat-verwijderd` |
| T6 | Auditregel ouder dan 13 maanden | verwijderd |
| T7 | Beheerder van tenant A vraagt seats, vrijgeven en audit met een seat-ID van tenant B | lijst zonder B; vrijgeven 404, B ongewijzigd |
| T8 | Vrijgeven tweemaal | 200, 200, één auditregel |
| T9 | Volle staffel (meer seats dan het abonnement) | nieuwe gebruiker krijgt toch een token (B-11) |
| T10 | Cursor: 250 seats, `limit=100` | drie pagina's, geen dubbels, geen ontbrekende |
| T11 | Migraties tweemaal toepassen, en een oudere code-versie tegen het nieuwe schema (alle migraties additief: test controleert dat er geen `DROP` of `RENAME` in voorkomt) | idempotent |

### 10.6 Rate limiting, CORS en transport

| # | Situatie | Verwacht |
|---|---|---|
| R1 | 21e `POST /v1/token` binnen het uur van dezelfde gebruiker | 429 met `Retry-After` |
| R2 | Andere gebruiker, zelfde tenant | 200 |
| R3 | 31e request per minuut vóór validatie (zelfde IP) | 429, geen JWKS-fetch, geen RSA-verificatie |
| R4 | `rate_limits` en logs bevatten nooit een IP-adres | slaagt |
| C1 | Preflight van `https://app.binnenzak.be` | 204 met de juiste CORS-headers, zonder `Allow-Credentials` |
| C2 | Preflight van `https://evil.example` | 403, geen CORS-headers |
| C3 | `GET /.well-known/jwks.json` | `Access-Control-Allow-Origin: *`, `max-age=3600`, inhoud = `packages/license/jwks.json` |
| C4 | `DELETE /v1/token` | 405 met `Allow: POST, OPTIONS` |
| C5 | Elke fout heeft exact `{ "code": … }` en geen echo van de invoer | slaagt |

### 10.7 CI

- De workflow deployt niet zonder `LICENTIE_API_LIVEGANG_KLAAR = ja` of buiten `main` (gecontroleerd met een test die de workflow-YAML leest, naar het voorbeeld van `apps/gezinsplan/src/deployWorkflow.test.ts`).
- Rollback met een commit die geen voorouder van `main` is, of met de huidige `main` zelf: de workflow stopt.
- Rollback naar een commit zonder deployment-record met status `success` (alleen `failure`, een andere task, een andere commit in `payload.commit`, een ref anders dan `main`): de workflow stopt vóór de audit en vóór elke secret (#96).
- De environment `license-api-production` wordt vóór de deploysleutel gecontroleerd: exact de branch `main` (#96).
- Een rollback blokkeert op een advisory in de productie-dependencies en op malware, ook in een dev-dependency.
- De privacy-guard scant `services/license-api` (gebeurt al: `services/` zit in de bronscan) en vindt geen domein buiten de allowlist.

### 10.8 Staffels, seat-levensloop en het interne endpoint (#20)

| # | Situatie | Verwacht |
|---|---|---|
| ST1–ST8 | Staffelstatus: 25/26/31/32 bij `tot-25`; 124/125/126 bij `tot-100`; 0 actief; onbekende staffel `pilot`; 500/501/625 bij `tot-500` | `binnen`, `overschreden` of `zwaar-overschreden` volgens §4.3; `onbekend` met `tierLimit` `null` |
| SL1–SL6 | Eerste aanmelding; laatst actief 30 en 31 dagen geleden; vrijgeven; opnieuw aanmelden; de tijdlijn van Jens (laatst actief dag 60) | telt 1; telt mee, telt niet; telt meteen niet; telt weer; vrij op dag 91 |
| SL7 | Willekeurige seat-sets | `countSeats().active` = aantal `seatStatus === 'actief'` = `active` in §4.7 = `seats.active` in §4.3 |
| SL8 | Documenttest op `docs/seats.html` | `FREE` = `INACTIVE_AFTER_DAYS + 1` (31), een staffel uit B-29, geen buffer en geen weigering |
| NB1–NB3 | `tot-25` met 40 actieve seats: een 41e en een bestaande gebruiker | `POST /v1/token` geeft 200; header en claims ongewijzigd (L7) |
| BH1, BH2 | `GET /v1/tenant` met en zonder abonnement | `tier`, `tierLimit`, `seats.active`, `tierStatus` (S13); zonder abonnement `tierStatus` `null` |
| AU1–AU6 | Audit: `seat-bezet` tussen vrijgaves op 09:14 en 11:02; ID; cursor over 250 regels met dezelfde `at`; oude numerieke cursor; regel zonder `sort_key`; migratie v2 | `seat-bezet` onderaan de dag, geen ordinale waarde; geen dubbels of ontbrekende; 400; getoond en aangevuld; idempotent, ook bij gelijktijdige isolates |
| IN1–IN9 | Intern endpoint: juiste sleutel; geen, verkeerde of Entra-sleutel; secret niet gezet of ongeldig; `Origin` of preflight; privacy van antwoord en logs; 61e request per uur; `?x=1` of ongeldige cursor; tenantisolatie; tenant zonder huidig of met verlopen abonnement | 200 met exact vijf sleutels per tenant; 401; 503 alleen hier; 403 zonder CORS; geen `oid`, Entra-`tid`, `s_`-ID of sleutel; 429; 400; eigen seats; niet in de lijst |

## 11. Open vragen (voor een mens)

1. ✅ **Beslist (B-38):** app-rol in Entra. **`Binnenzak.Admin` als app-rol** in plaats van een tabel `admins` (architectuur §7.5). Akkoord? Gevolg: IT van de klant wijst ook de beheerders toe in Entra.
2. ✅ **Beslist (B-33):** 13 maanden. **Bewaartermijn van het audit-log:** 13 maanden is een voorstel (een jaar terugkijken plus een maand marge). Geen ADR of beslissing legt dit vast. Graag een beslissing (B-xx), ook voor de DPIA (#32).
3. **Bunny Database:** we weten niet zeker of het product algemeen beschikbaar is, welk protocol de client gebruikt (libSQL over HTTP?), of het `STRICT`-tabellen en `ON CONFLICT … DO UPDATE` ondersteunt, en of uitvoering en opslag tot de EU/EER te beperken zijn (Q-03 vraag 3). Dat moet geverifieerd worden **vóór** de bouw van `src/db/bunny.ts`. Is het antwoord negatief: terugval Scaleway (ADR-0010), met dezelfde repository-interface.
4. **Deploysleutel van Bunny:** bestaat er een sleutel die alleen één Edge Script kan bijwerken? Zo niet, dan krijgt GitHub een account-API-sleutel waarmee ook de Pull Zone (logging, routingfilter, headers) te wijzigen is. Dat verruimt de uitzondering voor GitHub in het register, en vraagt een beslissing van de PO.
5. ✅ **Beslist (B-41):** apart houden. **Organisatienaam en facturatiegegevens** buiten deze database (§5.2), in afwijking van architectuur §7.5. Akkoord?
6. **Edge Scripting en `new Function`/`eval`:** onbekend of de runtime dat toelaat. Daarom gebruikt de runtime geen ajv (geen gegenereerde code), maar een handgeschreven whitelist-validator; ajv dient alleen in de tests om te controleren dat de API en de OpenAPI overeenkomen.
7. ✅ **Beslist (B-43):** in de repo én als `GET /openapi.yaml` op de API, afwijkend van het voorstel. Uitgevoerd in #118: het endpoint geeft de publieke versie van `services/license-api/openapi.yaml` terug: het bestand zonder het interne endpoint `/v1/intern/staffels` en de componenten die alleen dat endpoint gebruikt (de dienstsleutel, `InternLimit`, `OngeldigeDienstsleutel`, `TierAggregate*`; `src/openapiPubliek.ts`). Zo maakt de API geen intern oppervlak bekend, als `application/yaml`, met `Cache-Control: public, max-age=3600`, zonder authenticatie en zonder inhoud, met dezelfde security headers en rate limiting als de rest van de API. Geen CORS-wildcard (alleen de JWKS heeft die). Het endpoint staat ook in het bestand zelf (`/openapi.yaml`); de tests in `openapi-publiek.test.ts` bewaken dat.
8. **Interne staffels (#20):** (a) de random `sort_key` in plaats van de letterlijke (`at`, `id`) uit de review van #96 (§5.2); (b) `401 ongeldig-sso-token` voor een slechte dienstsleutel, of een aparte foutcode `ongeldige-dienstsleutel`; (c) tenants met een verlopen abonnement (na de gratie) zitten niet in §4.7. Graag een bevestiging bij de review.

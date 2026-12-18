# Spec: licentietoken en `@binnenzak/license` (active, grace, readonly)

- **Status:** Ontwerp, bij [#19](https://github.com/TimVanOnckelen/binnenzak/issues/19) (`tier:kritiek`). Vraagt een menselijke review van de security-keuzes (werkwijze, menselijke poort 3).
- **Bron van de beslissingen:** [ADR-0005](../adr/0005-licenties-gescheiden-controlevlak-offline-jwt.md) (JWT, ES256, 7 dagen, JWKS met `kid`, states), B-15 (14 dagen gratie, daarna alleen-lezen, openen en exporteren altijd), B-10 (gratis lokale versie zonder login), [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0007](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md) (gedeelde modus), [ADR-0010](../adr/0010-europese-leveranciers.md). Bij twijfel wint een aanvaarde ADR.
- **Grens met andere issues:** de licentie-API zelf (endpoint, ondertekenen, bewaren van de privésleutel, OpenAPI) is [#18](https://github.com/TimVanOnckelen/binnenzak/issues/18). Aanmelden met Entra (MSAL) is een apart issue. Deze spec legt vast wat **beide kanten** van de token moeten respecteren, en wat de client doet.

## 0. Samenvatting

| Vraag | Antwoord |
|---|---|
| Formaat | Compact JWS (JWT), `alg` = `ES256` (ECDSA P-256 met SHA-256), handtekening als 64 bytes `r‖s` (IEEE P1363, het formaat van WebCrypto en van RFC 7518 §3.4) |
| Verificatie | Lokaal, met WebCrypto (`crypto.subtle.importKey` + `verify`). **Geen nieuwe dependency**, geen eigen cryptografie |
| Vertrouwde sleutels | Een **meegebouwde JWKS** (`packages/license/jwks.json`), dezelfde die de API publiceert op het JWKS-endpoint. De client haalt **geen** sleutels op bij runtime (§4.2) |
| Geldigheid | `exp` = hoogstens 7 dagen na `iat`. `graceUntil` = hoogstens 14 dagen na `exp` |
| States | `active` (nu < `exp`), `grace` (`exp` ≤ nu < `graceUntil`), `readonly` (anders, of geen geldige token) |
| Cache | De ruwe token in `localStorage`, bij elke start opnieuw geverifieerd. **Niet** in de modus `shared` (dan alleen in het geheugen) |
| Netwerk | Alleen `https://api.binnenzak.be`, dat al in de CSP staat. Geen nieuw domein, geen nieuwe leverancier |
| Nooit midden in het werk | Een sessie zakt **nooit** van `active`/`grace` naar `readonly` terwijl de app open staat. De strengere state geldt pas bij de volgende start (§5.3) |

## 1. Dreigingsmodel en eerlijke grenzen

Licenties zijn een **drempel en een contractuele afspraak**, geen kopieerbeveiliging (ADR-0005, architectuur §7.4). De code is publiek (ADR-0009).

**Wel tegengehouden:**
- een zelfgemaakte of aangepaste token (andere `exp`, andere `apps`, andere handtekening);
- `alg: none`, HMAC met de publieke sleutel als geheim, een sleutel meegegeven in de header (`jwk`, `jku`, `x5u`, `x5c`);
- een gemanipuleerde cache in `localStorage` (de cache bevat alleen de token, nooit een afgeleide state, en wordt bij elke start opnieuw geverifieerd);
- een token van een andere gebruiker of tenant, zodra de app de aangemelde identiteit kent (§3.4).

**Bewust niet tegengehouden (aanvaard in ADR-0005):**
- de klok van het toestel terugzetten. Er is geen bescherming tegen; een "laatst gezien"-teller zou bij een verkeerde klok iemand onterecht in `readonly` kunnen zetten, en dat weegt zwaarder (§9, open vraag 4);
- de JavaScript-bundle aanpassen of in de devtools de state overschrijven.

## 2. Tokenformaat

### 2.1 Structuur

`BASE64URL(header) "." BASE64URL(payload) "." BASE64URL(signature)`

- Precies drie delen, alleen tekens `[A-Za-z0-9_-]`, **geen** padding (`=`).
- Totale lengte hoogstens **4096 tekens**. Langer: weigeren zonder te decoderen.
- `signature` decodeert tot **exact 64 bytes**. Een DER-handtekening (zoals Node `crypto.sign` standaard geeft) wordt geweigerd. De API van #18 tekent met WebCrypto of met `dsaEncoding: 'ieee-p1363'`.

### 2.2 Header

```json
{ "alg": "ES256", "typ": "JWT", "kid": "bz-2026-12-a" }
```

| Veld | Regel |
|---|---|
| `alg` | Verplicht, exact `"ES256"`. De client kiest het algoritme zelf, en leest het **niet** uit de header om een sleutel of algoritme te kiezen |
| `typ` | Verplicht, exact `"JWT"` |
| `kid` | Verplicht, `^[A-Za-z0-9._-]{1,64}$`, en moet voorkomen in de vertrouwde JWKS |
| andere velden | **Weigeren** (ook `crit`, `jwk`, `jku`, `x5u`, `x5c`). Een strikte header is eenvoudiger te reviewen dan een lijst van verboden velden |

### 2.3 Payload (claims)

```json
{
  "iss": "https://api.binnenzak.be",
  "sub": "<pseudonieme gebruikers-ID: Entra oid>",
  "tid": "<tenant-ID>",
  "apps": ["gezinsplan"],
  "tier": "tot-25",
  "deviceMode": "personal",
  "features": ["m365-opslag"],
  "iat": 1765756800,
  "exp": 1766361600,
  "graceUntil": 1767571200
}
```

| Claim | Type | Regel | Bij overtreding |
|---|---|---|---|
| `iss` | string | Exact `https://api.binnenzak.be` (constante in de code, testbaar overschrijfbaar) | weigeren |
| `sub` | string | 1–128 tekens. Pseudoniem (ADR-0005). Nooit een naam of e-mailadres | weigeren |
| `tid` | string | 1–128 tekens | weigeren |
| `apps` | string[] | 0–32 elementen, elk `^[a-z0-9-]{1,32}$` | weigeren |
| `tier` | string | `^[a-z0-9-]{1,32}$`. De client interpreteert het niet in v1 (staffels: #20) | weigeren |
| `deviceMode` | string | `"personal"` of `"shared"`. Een **onbekende** waarde maakt de token niet ongeldig, maar geldt als `shared` (fail closed, zoals `resolveDevicePolicy` in `@binnenzak/core`) | als `shared` behandelen |
| `features` | string[] | 0–64 elementen, elk `^[a-z0-9-]{1,32}$` | weigeren |
| `iat` | integer (s) | `iat` ≤ nu + 300 s (klokverschil) | weigeren |
| `exp` | integer (s) | `exp` ≤ `iat` + 7 d + 300 s. Een `exp` vóór `iat` mag (een token die meteen in gratie start, zie §5.2) | weigeren |
| `graceUntil` | integer (s) | `exp` ≤ `graceUntil` ≤ `exp` + 14 d | weigeren |
| andere claims | – | Genegeerd (voorwaartse compatibiliteit), nooit gelogd of doorgegeven | – |

`iss` en `iat` staan niet in de opsomming van ADR-0005, maar zijn standaardclaims die de beslissing niet veranderen. `iss` vraagt het issue zelf; `iat` is nodig voor de controle op de looptijd.

Architectuur §7.4 toont een voorbeeld met `plan` in plaats van `tier`. ADR-0005 en het issue zeggen `tier`; die gelden.

**Geen `aud`-claim:** de sleutels in de JWKS tekenen **alleen** licentietokens. Dat is een verplichting voor #18 (§4.4).

### 2.4 Volgorde van verificatie

1. Lengte en tekenset (§2.1). Geen decodering bij een fout.
2. Header decoderen en strikt controleren (§2.2).
3. Sleutel opzoeken op `kid` in de vertrouwde JWKS. Onbekend: `onbekende-sleutel`.
4. Handtekening controleren met `crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, ascii(header + "." + payload))`.
5. **Pas daarna** de payload als JSON parsen en de claims valideren (§2.3).
6. Toepassingsregels (§3.4): `apps` bevat de app, `sub`/`tid` komen overeen als ze gekend zijn.

Base64url-decodering en JSON-parsing zijn de enige zelfgeschreven onderdelen. Dat is formaatcode, geen cryptografie. JSON-parsing gebeurt met `JSON.parse` en een controle dat het resultaat een gewoon object is (geen array, geen `null`); `__proto__` en vergelijkbare sleutels worden niet gekopieerd.

## 3. API van `@binnenzak/license`

Puur waar het kan: geen DOM, de klok en `fetch` worden geïnjecteerd. Alleen `verifyLicenseToken` gebruikt `crypto.subtle`.

### 3.1 Types

```ts
export type LicenseState = 'active' | 'grace' | 'readonly'

export interface LicenseClaims {
  sub: string; tid: string; apps: string[]; tier: string
  deviceMode: 'personal' | 'shared'          // onbekend al omgezet naar 'shared'
  features: string[]; iat: number; exp: number; graceUntil: number
}

export type LicenseErrorCode =
  | 'ongeldig-formaat'      // §2.1, §2.2, base64url of JSON
  | 'onbekende-sleutel'     // kid niet in de vertrouwde JWKS
  | 'ongeldige-handtekening'
  | 'ongeldige-claims'      // §2.3
  | 'andere-gebruiker'      // §3.4
  | 'netwerk'               // ophalen mislukt (offline, time-out)
  | 'server-weigert'        // 4xx van de API
  | 'server-fout'           // 5xx of onverwacht antwoord

export interface LicenseStatus {
  state: LicenseState
  claims: LicenseClaims | null    // null als er geen geldige token is
  reason?: 'geen-token' | 'verlopen' | 'app-niet-in-licentie'
}
```

`LicenseError` heeft alleen een `code` en een vaste Nederlandse boodschap per code. **Nooit** de token, een claim of een antwoord van de server in de boodschap.

### 3.2 Functies

| Functie | Doet |
|---|---|
| `verifyLicenseToken(token, { jwks, now, issuer?, expected? }): Promise<LicenseClaims>` | §2.4. Gooit `LicenseError`. Kent geen state |
| `licenseState(claims \| null, { app, now }): LicenseStatus` | §5.1. Puur, synchroon |
| `fetchLicenseToken({ fetch?, baseUrl, getSsoToken, signal }): Promise<string>` | §6. Geeft de ruwe token terug, verifieert niet. Zonder `fetch` die van de browser, pas bij het verzoek opgezocht (#187): zo bevatten `@binnenzak/ui` en de apps zelf geen netwerknaam |
| `createLicenseCache(storage \| null)` | `read()`, `write(token)`, `clear()`. `null` = modus `shared`: alleen in het geheugen |
| `TRUSTED_JWKS` | De meegebouwde JWKS uit `jwks.json`, gevalideerd bij het laden (§4.1) |

### 3.3 `now`

Altijd `() => number` in milliseconden, standaard `Date.now`. Alle vergelijkingen gebeuren in seconden (`Math.floor(now() / 1000)`).

### 3.4 Toepassingsregels

- `apps` bevat de naam van de app niet (bv. `"gezinsplan"` of `"signaleringsplan"`, #187): de token is **geldig**, maar de state is `readonly` met reden `app-niet-in-licentie`. Standaard bevat `apps` de hele bundel (B-60).
- `expected.sub` en `expected.tid` (de `oid` en `tid` uit de aanmelding, zodra die bestaat): wijkt de token af, dan `andere-gebruiker`. Zonder aanmelding worden ze niet meegegeven. Zo gebruikt een tweede persoon op hetzelfde persoonlijke toestel niet de token van de eerste.

## 4. Sleutels, JWKS en rotatie

### 4.1 `packages/license/jwks.json`

```json
{
  "keys": [
    { "kty": "EC", "crv": "P-256", "x": "…", "y": "…", "kid": "bz-2026-12-a", "use": "sig", "alg": "ES256" }
  ]
}
```

- Eén bron: de client bundelt dit bestand, de API van #18 publiceert hetzelfde bestand op haar JWKS-endpoint (pad volgens de OpenAPI van #18). Zo kunnen IT en auditors de sleutels nagaan.
- Bij het laden (en in een test op het echte bestand) geldt: elke sleutel heeft `kty: "EC"`, `crv: "P-256"`, `alg: "ES256"`, `use: "sig"`, een geldige `kid`, en **geen** `d` (privédeel) of andere privévelden. Dubbele `kid` is een fout. Een ongeldige JWKS laat de build of de test falen.
- Tot #18 een eerste sleutel levert, is de lijst leeg. Dan is geen enkele token geldig; dat is geen probleem, want er bestaat nog geen organisatiemodus in productie.

### 4.2 Waarom meegebouwd en niet opgehaald

- Een opgehaalde JWKS moet ook offline beschikbaar zijn, dus gecachet. Een gecachete JWKS kan een gebruiker in `localStorage` vervangen door een eigen sleutel, en dan elke token vervalsen. Met een meegebouwde JWKS moet hij de bundle aanpassen.
- Geen extra request, geen extra foutgeval.
- **Prijs:** een nieuwe sleutel werkt pas na een app-update. Daarom altijd een **reservesleutel** (§4.3).

### 4.3 Rotatieprocedure

De JWKS bevat altijd twee sleutels: de **actieve** (waarmee #18 tekent) en een **reserve** (al gepubliceerd, nog niet gebruikt). De privésleutels staan alleen in de secret-opslag van de API (#18), nooit in de repo of in CI-logs.

**Geplande rotatie (jaarlijks):**

| Stap | Wanneer | Wat |
|---|---|---|
| 1 | T0 | Maak een nieuwe reservesleutel R2 (WebCrypto, P-256, script van #18). Voeg de publieke JWK toe aan `jwks.json`. PR, review, deploy van app en API |
| 2 | T0 + minstens 14 dagen | Zodat de app bij (bijna) iedereen bijgewerkt is. Zet in de API de vorige reserve R1 als actieve tekensleutel. De oude actieve A0 tekent niet meer |
| 3 | Stap 2 + minstens **21 dagen** (7 dagen `exp` + 14 dagen gratie) | Verwijder A0 uit `jwks.json`. Elke token van A0 zat dan al voorbij `graceUntil`. Vernietig de privésleutel van A0 |

Het issue vraagt "oude sleutel nog 14 dagen geldig". Deze spec kiest **minstens 21 dagen**: korter zou een token die vlak vóór de wissel getekend werd, vóór het einde van haar gratie ongeldig maken, en dat breekt B-15. 21 dagen voldoet ook aan "minstens 14".

**Noodrotatie (privésleutel gelekt):** zet de reserve meteen actief, verwijder de gelekte sleutel meteen uit `jwks.json`, deploy app en API, en maak een nieuwe reserve. Wie een token van de gelekte sleutel heeft, valt na de app-update in `readonly` (geen geldige token) tot de volgende aanmelding met netwerk, die meteen een nieuwe token geeft. Dat aanvaarden we: openen en exporteren blijven werken.

**Oude app, nieuwe sleutel:** krijgt een niet-bijgewerkte app een token met een onbekende `kid`, dan behoudt ze de vorige geldige token uit de cache, en toont ze een melding "Herlaad de app om bij te werken". Stap 2 wacht daarom minstens 14 dagen.

### 4.4 Verplichtingen voor #18 (de tekenkant)

- Tekenen met ES256, handtekening in P1363 (64 bytes), header precies `{alg, typ, kid}`.
- Een tekensleutel tekent **alleen** licentietokens.
- `exp` = min(`iat` + 7 d, einde abonnement). `graceUntil` = `exp` + 14 d, of vroeger als het contract dat vraagt.
- Na het einde van het abonnement: een token met `exp` = einde abonnement (dus meteen gratie) tot `graceUntil`; daarna geen token meer maar een 403 met een vaste foutcode.
- `sub` is de `oid` (of `sub` bij Google), nooit een naam of e-mailadres.

## 5. State en levensloop

### 5.1 Bepaling

```
geen geldige token             → readonly (reden geen-token)
apps bevat de app niet         → readonly (reden app-niet-in-licentie)
nu < exp                       → active
exp ≤ nu < graceUntil          → grace
graceUntil ≤ nu                → readonly (reden verlopen)
```

Grenzen: op exact `exp` is het `grace`, op exact `graceUntil` is het `readonly`.

### 5.2 Wat elke state mag

| Handeling | `active` | `grace` | `readonly` |
|---|---|---|---|
| Plan openen (lokaal, bestand, later de cloud) | ja | ja | **ja** |
| Bewerken, opmerkingen, ongedaan maken | ja | ja | nee |
| Exporteren: PNG, SVG, afdrukken, "Bewaren als bestand" (`.binnenzak`) | ja | ja | **ja** |
| Melding | geen | waarschuwing (§7) | info (§7) |

"Bewaren als bestand" telt als export (B-15, principe 5: eigen gegevens blijven exporteerbaar). Let op: de bestaande alleen-lezen-weergave voor een bestand uit een nieuwere versie zet die knop uit. Dat blijft zo voor dát geval; de licentie-`readonly` is een **aparte** vlag.

### 5.3 Wanneer de state wordt bepaald

- **Bij de start**, uit de gecachete token (offline mogelijk), en opnieuw na een geslaagde vernieuwing.
- **Een vernieuwing mag de state alleen verbeteren** tijdens een sessie (`readonly` → `grace` → `active`). Ze wordt nooit strenger zolang de app open staat, ook niet als `graceUntil` voorbijgaat. Waarom: ADR-0005, niemand midden in een crisisgesprek buitensluiten. De strengere state geldt bij de volgende start.
- De modus `shared` wist bij afmelden of inactiviteit alles (#13); de volgende sessie start opnieuw.

### 5.4 Vernieuwen

- Bij de start als er netwerk is, en daarna hoogstens één keer per 12 uur terwijl de app open staat, plus bij het `online`-event als de laatste poging mislukte.
- Mislukt de vernieuwing, dan blijft de gecachete token gelden. Geen melding bij een netwerkfout; de state zegt genoeg.
- Een opgehaalde token die de verificatie niet doorstaat, vervangt de cache **niet**.

### 5.5 Gratis lokale versie (B-10)

Zonder aanmelding is er geen licentie nodig. Dat is geen vierde licentiestate: de app kent `{ kind: 'gratis' }` of `{ kind: 'organisatie', status: LicenseStatus }`. In v1 bestaat alleen `gratis` in productie, tot de aanmelding er is.

## 6. Ophalen (client)

- `POST {baseUrl}{pad}` met `baseUrl` = `https://api.binnenzak.be`. Het pad komt uit de OpenAPI van #18 en staat op één plaats in de code. (Architectuur §7.6 zegt `/v1/license/token`, #18 zegt `/v1/token`; #18 beslist.)
- Header `Authorization: Bearer <SSO-token voor onze API>`. **Geen body** (of `{}` als de OpenAPI dat vraagt). Nooit inhoud, namen, e-mailadressen of plan-ID's (ADR-0001).
- `credentials: 'omit'`, `cache: 'no-store'`, `redirect: 'error'`, time-out 10 s via `AbortSignal`.
- Antwoord: `200` met `Content-Type: application/json` en exact `{ "token": "<jwt>" }`, hoogstens 8 KB. Elk ander antwoord: `server-fout`. `401`/`403`: `server-weigert`.
- De CSP laat `https://api.binnenzak.be` al toe in `connect-src`. Er komt geen nieuw domein bij en geen nieuwe leverancier: de API draait bij de host uit het register (Bunny.net, onder voorbehoud van de openstaande vragen daar).

## 7. Meldingen (UI)

Via de bestaande `Notice` (live region, toetsenbord, sluitbaar, `id: 'licentie'` zodat er maar één is). Teksten in `nl-BE.json`. Datums als datum, zonder uur.

| State | Toon | Tekst (voorstel) |
|---|---|---|
| `grace` | `warning` | "Je licentie kon niet vernieuwd worden. Je kan gewoon verder werken tot {datum}. Maak verbinding met het internet, of vraag je beheerder om hulp." |
| `readonly` (verlopen, geen token) | `info` | "Alleen lezen: er is geen geldige licentie. Je kan plannen openen, afdrukken en exporteren. Vraag je beheerder om hulp." |
| `readonly` (app niet in licentie) | `info` | "Alleen lezen: {de naam van de app} zit niet in de licentie van je organisatie. Je kan plannen openen, afdrukken en exporteren." Bv. "Gezinsplan" of "het Signaleringsplan" (#187). |
| onbekende sleutel bij vernieuwen | `info` | "Er is een nieuwe versie. Herlaad de app om bij te werken." |

Geen tenant-ID, gebruikers-ID of tier in een melding.

De koppeling (sessie, vernieuwen, sessieregel) is gedeeld in `@binnenzak/ui` (`useOrganisationLicense`, #187, B-61); de teksten staan in de `nl-BE.json` van elke app, want ze noemen de naam van de app.

## 8. Foutgevallen

| Geval | Gedrag |
|---|---|
| Geen token in de cache, offline | `readonly` (geen-token), melding. Openen en exporteren werken |
| Gecachete token ongeldig (gemanipuleerd, kapot) | Cache wissen, vernieuwen proberen. Lukt dat niet: `readonly` |
| Gecachete token met een `kid` die na een update niet meer vertrouwd is | Idem |
| Vernieuwen: netwerkfout of time-out | Gecachete token blijft. Opnieuw bij `online` of na 12 uur |
| Vernieuwen: 401/403 | Gecachete token blijft tot ze vanzelf verloopt (zachte afdwinging) |
| Vernieuwen: token ongeldig | Weigeren, cache niet vervangen, foutcode bewaren voor de diagnose |
| `localStorage` niet beschikbaar of vol | Token alleen in het geheugen, zoals in `shared` |
| `crypto.subtle` niet beschikbaar (geen secure context) | Geen enkele token is geldig: `readonly`. De app draait in productie altijd via HTTPS |
| Klok van het toestel fout | Geen correctie (§1). Een `iat` meer dan 5 minuten in de toekomst wordt geweigerd |

## 9. Beveiligings- en privacyoverwegingen

- **Geen inhoud naar de API** (ADR-0001): het request bevat alleen het SSO-token. Test: het request heeft geen body of een lege body.
- **Logs en diagnose** (B-16): alleen `LicenseErrorCode`'s en de state. Nooit de token, `sub`, `tid`, `tier` of het SSO-token. Ook niet in `console`.
- **Opslag:** de cache bevat de token (met pseudonieme `sub` en `tid`). Dat is geen inhoud, maar wel een identificator: in de modus `shared` blijft ze alleen in het geheugen, en `wipeOrigin` wist `localStorage` al volledig. De sleutel `binnenzak_license_token` komt in `LOCAL_STORAGE_KEYS` en in de cookieverklaring.
- **`deviceMode` uit de token** gaat door `resolveDevicePolicy`: een token kan de modus alleen strenger maken (`shared`), nooit een opgelegde `shared` uitzetten. Is de modus volgens de build of de token `shared`, dan wordt een gecachete token meteen gewist.
  - De sessie geeft de modus door in de snapshot (`deviceMode`), los van de sessieregel: een strengere state wacht op de volgende start, een strengere modus niet. Eenmaal `shared`, blijft de sessie `shared`.
  - Wordt het `shared` terwijl het tabblad `personal` is, dan zet de app in `sessionStorage` de markering `binnenzak_device_shared`, verwittigt ze de andere tabbladen (bericht `gedeeld` op het kanaal `gezinsplan-sessie`), wist ze IndexedDB, localStorage en Cache Storage en herlaadt ze in `shared` met het scherm "Je sessie is beëindigd" (`?sessie=gedeeld`). Andere tabbladen in `personal` doen hetzelfde. De markering kan de modus alleen strenger maken, blijft bij afmelden staan en verdwijnt met het tabblad. Ze staat in de cookieverklaring.
- **Algoritme vast:** alleen ES256, alleen sleutels uit de meegebouwde JWKS, geen sleutels uit de header.
- **Geen nieuwe dependency:** alles met WebCrypto, zoals de spec versleuteling. Een audited JWT-bibliotheek (bv. `jose`) is het alternatief; de reden om ze niet te nemen is dat we maar één algoritme met een strikte header nodig hebben, en dat de verificatie zelf in WebCrypto gebeurt.

**Open vragen (voor een mens):**
1. ✅ Beslist (B-39): ja. Is `readonly` voor iemand die **nooit** een geldige token had (eerste start offline, of cache kapot en offline) de juiste keuze? Het alternatief (gratie zonder token) is te omzeilen door de cache te wissen.
2. ✅ Beslist (B-40): ja. Mag een organisatiegebruiker in `readonly` zich afmelden en verder werken in de gratis lokale versie (B-10)? Technisch kan dat; deze spec houdt het niet tegen.
3. ✅ Beslist (B-34): 21 dagen. Bevestigt de PO de 21 dagen (in plaats van 14) voor het weghouden van een oude sleutel?
4. ✅ Beslist (B-42): niet in v1. Bescherming tegen een teruggezette klok: bewust niet in v1. Akkoord?
5. Waar bewaart #18 de privésleutel bij Bunny (Edge Scripting-secrets)? Hangt af van de openstaande vragen in het leveranciersregister.

## 10. Testgevallen

Tests met Vitest, sleutels gemaakt met `crypto.subtle.generateKey` in de test (Node 22). Een kleine testhelper `signTestToken(claims, key, header?)` in `packages/license/src/testkit.ts`, alleen voor tests (niet geëxporteerd uit `index.ts`).

### 10.1 Verificatie (vervalst token wordt geweigerd)

| # | Geval | Verwacht |
|---|---|---|
| V1 | Geldige token, bekende `kid` | claims |
| V2 | Eén teken in de payload gewijzigd | `ongeldige-handtekening` |
| V3 | Handtekening van een andere sleutel met dezelfde `kid` | `ongeldige-handtekening` |
| V4 | `alg: "none"`, lege handtekening | `ongeldig-formaat` |
| V5 | `alg: "HS256"` met de publieke sleutel als HMAC-geheim | `ongeldig-formaat` |
| V6 | Header met `jwk`, `jku`, `x5u` of `crit` | `ongeldig-formaat` |
| V7 | Onbekende `kid` / geen `kid` | `onbekende-sleutel` / `ongeldig-formaat` |
| V8 | DER-handtekening in plaats van 64 bytes | `ongeldig-formaat` |
| V9 | Twee of vier delen, padding `=`, tekens buiten base64url, > 4096 tekens | `ongeldig-formaat` |
| V10 | Payload is geen object (array, `null`, getal), of geen JSON | `ongeldig-formaat` |
| V11 | Verkeerde `iss`; ontbrekende of verkeerd getypte claim | `ongeldige-claims` |
| V12 | `exp` > `iat` + 7 d + 300 s; `graceUntil` < `exp`; `graceUntil` > `exp` + 14 d | `ongeldige-claims` |
| V13 | `iat` meer dan 300 s in de toekomst | `ongeldige-claims` |
| V14 | Onbekende `deviceMode` | geldig, `deviceMode: 'shared'` |
| V15 | Onbekende extra claim | geldig, claim niet in het resultaat |
| V16 | `expected.sub` of `expected.tid` wijkt af | `andere-gebruiker` |
| V17 | Boodschap van elke `LicenseError` bevat geen token, `sub` of `tid` | – |

### 10.2 State (7 dagen offline, gratie, alleen-lezen)

| # | Nu | Verwacht |
|---|---|---|
| S1 | `iat` + 6 d 23 u (offline, uit de cache) | `active` |
| S2 | exact `exp` | `grace` |
| S3 | `exp` + 13 d 23 u | `grace` |
| S4 | exact `graceUntil` | `readonly` (verlopen) |
| S5 | geen token | `readonly` (geen-token) |
| S6 | `apps` zonder `gezinsplan` | `readonly` (app-niet-in-licentie) |
| S7 | `exp` < `iat` (abonnement net afgelopen) | meteen `grace` |

### 10.3 Rotatie (gedocumenteerd en getest)

| # | Geval | Verwacht |
|---|---|---|
| R1 | JWKS {A0, R1}: token van A0 én van R1 | beide geldig |
| R2 | JWKS {R1, R2} (A0 verwijderd): token van A0 | `onbekende-sleutel` |
| R3 | Vernieuwing levert token met onbekende `kid`, cache heeft geldige A0-token | cache blijft, state uit A0-token, vlag "update nodig" |
| R4 | Het echte `jwks.json`: alleen EC P-256, `alg` ES256, `use` sig, geldige en unieke `kid`, **geen `d`** | slaagt |
| R5 | JWKS met een privésleutel (`d`) of dubbele `kid` | laden faalt |

### 10.4 Cache, ophalen en sessie

| # | Geval | Verwacht |
|---|---|---|
| C1 | Modus `personal`: geldige token wordt bewaard en na een "herstart" opnieuw geverifieerd | zelfde state |
| C2 | Modus `shared`: niets in `localStorage` na ophalen | leeg |
| C3 | Gemanipuleerde token in `localStorage` | geweigerd, cache gewist, `readonly` zonder netwerk |
| C4 | Ophalen: request zonder body, met `Authorization`, `credentials: 'omit'`, naar `https://api.binnenzak.be` | – |
| C5 | Antwoord met extra veld, verkeerd content-type, > 8 KB, 500 | `server-fout` |
| C6 | Netwerkfout | gecachete token blijft geldig |
| C7 | Sessie in `grace`, klok gaat voorbij `graceUntil` | state blijft `grace` tot de herstart (§5.3) |
| C8 | Sessie in `readonly`, vernieuwing lukt | `active` zonder herstart |

### 10.5 App (component- en e2e-test)

| # | Geval | Verwacht |
|---|---|---|
| A1 | `readonly`: bestand openen werkt, PNG, SVG, afdrukken en "Bewaren als bestand" werken | – |
| A2 | `readonly`: geen bewerkbare velden, `update`, ongedaan maken en opmerkingen geweigerd | – |
| A3 | `grace`: waarschuwing met de datum, bewerken werkt | – |
| A4 | Meldingen bereikbaar en sluitbaar met het toetsenbord, axe zonder fouten | – |
| A5 | `gratis` (geen aanmelding): geen licentiemelding, alles werkt zoals nu | – |

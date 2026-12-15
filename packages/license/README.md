# @binnenzak/license

Licentietoken ophalen, lokaal verifiëren en de state bepalen (`active`, `grace`, `readonly`).
Bron: [spec licentietoken](../../docs/specs/licentietoken.md), [ADR-0005](../../docs/adr/0005-licenties-gescheiden-controlevlak-offline-jwt.md), B-15.

## Wat erin zit

| Bestand | Doet |
|---|---|
| `src/verify.ts` | `verifyLicenseToken`: strikte header (`alg` ES256, `typ` JWT, `kid`), handtekening met WebCrypto (ECDSA P-256, SHA-256, 64 bytes P1363), daarna de claims |
| `src/encoding.ts` | base64url, strikt en canoniek |
| `src/state.ts` | `licenseState`: puur, `active` → `grace` → `readonly` |
| `src/jwks.ts` | `parseJwks` en `TRUSTED_JWKS`: de meegebouwde sleutels uit `jwks.json` |
| `src/cache.ts` | `createLicenseCache`: de ruwe token in `localStorage` (`binnenzak_license_token`), of alleen in het geheugen (modus `shared`) |
| `src/fetch.ts` | `fetchLicenseToken`: `POST https://api.binnenzak.be/v1/token`, alleen met het SSO-token, zonder body |
| `src/session.ts` | `createLicenseSession`: start uit de cache, vernieuwen, en de sessieregel (de state wordt tijdens een sessie alleen beter) |
| `src/testkit.ts` | Alleen voor tests: sleutels maken en tokens tekenen. Niet geëxporteerd |

Geen dependency: alles met WebCrypto. Geen eigen cryptografie; zelfgeschreven is alleen formaatcode (base64url, JSON, claimcontrole).

## Vertrouwde sleutels (`jwks.json`)

- De app bundelt `jwks.json` en haalt **geen** sleutels op tijdens het draaien (spec §4.2). Hetzelfde bestand publiceert de API van #18 op haar JWKS-endpoint.
- Alleen publieke sleutels: `kty` EC, `crv` P-256, `alg` ES256, `use` sig, `kid`, `x`, `y`. Elk ander veld, en zeker `d` (het privédeel), laat de test falen (`jwks.test.ts`, R4 en R5).
- Leeg tot #18 een eerste sleutel levert. Dan is geen enkele token geldig; er bestaat nog geen organisatiemodus in productie.
- Er staan altijd twee sleutels in: de **actieve** (waarmee de API tekent) en een **reserve** (al gepubliceerd, nog niet gebruikt).

## Sleutelrotatie

Waarom zo: een nieuwe sleutel werkt pas na een app-update (de JWKS zit in de bundle). Daarom komt een sleutel eerst als reserve in de app, en tekent de API er pas later mee.

**Geplande rotatie (jaarlijks)**

| Stap | Wanneer | Wat |
|---|---|---|
| 1 | T0 | Maak een nieuwe reservesleutel R2 (WebCrypto, P-256, met het script van #18). Voeg alleen de publieke JWK toe aan `jwks.json`. PR, review, deploy van app en API |
| 2 | T0 + minstens 14 dagen | Zodat (bijna) iedereen de nieuwe app heeft. De API tekent voortaan met R1 (de vorige reserve). De oude actieve sleutel A0 tekent niet meer |
| 3 | Stap 2 + minstens **21 dagen** | Verwijder A0 uit `jwks.json` en vernietig de privésleutel. Elke token van A0 zat dan al voorbij `graceUntil` |

Waarom 21 dagen en niet 14: een token die vlak vóór stap 2 getekend werd, is 7 dagen geldig en heeft daarna 14 dagen gratie (B-15). Wie A0 vroeger verwijdert, zet zo iemand te vroeg in alleen-lezen. 21 dagen voldoet ook aan "minstens 14".

**Noodrotatie (privésleutel gelekt):** zet de reserve meteen actief, verwijder de gelekte sleutel meteen uit `jwks.json`, deploy app en API, en maak een nieuwe reserve. Wie nog een token van de gelekte sleutel heeft, valt na de app-update in `readonly` tot de volgende vernieuwing met netwerk. Openen en exporteren blijven werken.

**Oude app, nieuwe sleutel:** krijgt een niet-bijgewerkte app een token met een onbekende `kid`, dan houdt ze de vorige geldige token uit de cache en toont ze "Er is een nieuwe versie. Herlaad de app om bij te werken." (`updateNeeded`).

**Getest in** `src/jwks.test.ts` (R1, R2, R4, R5) en `src/session.test.ts` (R3).

## Verplichtingen voor de tekenkant (#18)

- ES256, handtekening in P1363 (64 bytes). Node `crypto.sign` geeft standaard DER: gebruik `dsaEncoding: 'ieee-p1363'` of WebCrypto. DER wordt geweigerd.
- Header precies `{ "alg": "ES256", "typ": "JWT", "kid": "…" }`; elk ander veld wordt geweigerd.
- `iss` = `https://api.binnenzak.be`; `exp` ≤ `iat` + 7 dagen; `exp` ≤ `graceUntil` ≤ `exp` + 14 dagen.
- Een tekensleutel tekent alleen licentietokens. `sub` is pseudoniem (Entra `oid`), nooit een naam of e-mailadres.
- Antwoord van het token-endpoint: `200`, `Content-Type: application/json`, exact `{ "token": "…" }`, hoogstens 8 KB. Het pad staat op één plaats: `LICENSE_TOKEN_PATH` in `src/fetch.ts`.

## Privacy

- Naar de API gaat alleen het SSO-token in `Authorization`. Geen body, geen cookies, geen referrer, geen inhoud (ADR-0001).
- `LicenseError` heeft een vaste boodschap per code; nooit de token, `sub`, `tid` of `tier`.
- In de modus `shared` (of met `deviceMode: "shared"` in de token) blijft de token alleen in het geheugen (ADR-0007).

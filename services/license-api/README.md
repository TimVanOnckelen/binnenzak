# @binnenzak/license-api

Het controlevlak voor licenties ([ADR-0005](../../docs/adr/0005-licenties-gescheiden-controlevlak-offline-jwt.md), issue #18): een Entra ID-token in, een ondertekende licentietoken uit, plus vier beheer-endpoints. Ontvangt nooit inhoud ([ADR-0001](../../docs/adr/0001-local-first-geen-inhoud-op-onze-servers.md)) en bewaart geen namen of e-mailadressen.

- **Gedrag:** [`docs/specs/licentie-api.md`](../../docs/specs/licentie-api.md)
- **Contract:** [`openapi.yaml`](openapi.yaml) (OpenAPI 3.1, bron van de waarheid; de tests S11 tot S13 houden code en contract gelijk)
- **Token:** [`docs/specs/licentietoken.md`](../../docs/specs/licentietoken.md) en `@binnenzak/license`

## Status

De code en de tests zijn klaar; **productie is dicht**. Twee dingen houden de livegang tegen, bewust:

1. De repo-variabele `LICENTIE_API_LIVEGANG_KLAAR` staat niet op `ja`. De PO zet die pas na de schriftelijke, positieve antwoorden van Bunny op alle vragen van Q-03 (1 tot 5), als het [leveranciersregister](../../docs/specs/leveranciers.md) voor Bunny E1 tot en met E5 als ✅ toont (spec §8.1).
2. Er is nog geen databaseclient voor Bunny Database (`src/db/bunny.ts`, spec open vraag 3). Tot dan geeft elk request `503`.

Daarnaast is `packages/license/jwks.json` leeg tot een mens de eerste sleutel maakt (zie [Sleutelbeheer](#sleutelbeheer)). Tot dan geeft `POST /v1/token` `503` en faalt de smoketest.

## Opbouw

| Bestand | Wat |
|---|---|
| `src/index.ts` | Entry van het Edge Script (alleen hier hangt iets van Bunny af) |
| `src/app.ts` | Router: `Request → Response`, volgorde van de controles |
| `src/routes.ts` | Routetabel (één bron voor router, logging en de OpenAPI-test) |
| `src/validate.ts` | Strikte whitelist voor body, query en pad-ID; groottelimieten |
| `src/entra.ts` | Validatie van het Entra-token (RS256 via WebCrypto, JWKS-cache) |
| `src/sign.ts`, `src/token.ts` | ES256-licentietoken en de termijnen (7 dagen, 14 dagen gratie) |
| `src/admin.ts` | Tenantstatus, seats, vrijgeven, audit |
| `src/tiers.ts` | Staffeltabel en staffelstatus (B-29, #20) |
| `src/intern.ts` | Intern endpoint voor de meldingsdienst: dienstsleutel en aggregaten (ADR-0013, #20) |
| `src/ratelimit.ts`, `src/log.ts`, `src/cleanup.ts` | Rate limiting, logging zonder persoonsgegevens, bewaartermijnen |
| `src/db/` | Repository-interface, migraties (alleen additief) en de node:sqlite-adapter voor de tests |
| `scripts/` | Sleutel maken, smoketest, bundelcontrole en commit kiezen voor de deploy. Het uploadscript staat in de root: `scripts/bunny-edge-script.sh` |

## Lokaal

```sh
npm test                                   # alle tests, ook deze service (node:sqlite, geen netwerk)
npm run build -w @binnenzak/license-api    # typecheck en één bundel: dist/license-api.mjs
node services/license-api/scripts/controleer-bundel.mjs
```

De tests gebruiken een nep-JWKS van Microsoft, RSA- en ES256-sleutels uit WebCrypto en een vaste klok. Er gaat niets over het netwerk.

## Setup (eenmalig, door een mens)

Pas na de antwoorden van Bunny. Elke stap hieronder is manueel; CI doet geen van deze dingen.

1. **Entra-app-registratie** in onze tenant (multitenant):
   - `accessTokenAcceptedVersion: 2` in het manifest;
   - een scope `license.read` onder "Een API beschikbaar maken";
   - de app-rollen `Binnenzak.User` en `Binnenzak.Admin` (toewijsbaar aan gebruikers en groepen);
   - **geen** API-machtigingen voor Microsoft Graph aan de serverkant.
   De client-ID wordt `ENTRA_AUDIENCE`. Bij de klant: "Gebruikerstoewijzing vereist" in de enterprise app (architectuur §7.4).
2. **Edge Script** bij Bunny aanmaken (standalone), en een **Pull Zone** voor `api.binnenzak.be` met routingfilter EU/EER, logging **uit** en HTTPS geforceerd. CNAME bij Vimexx.
3. **Bunny Database** aanmaken in de EU (na verificatie, open vraag 3), en `src/db/bunny.ts` bouwen (aparte PR, met tests tegen dezelfde repository-interface).
4. **Variabelen en secrets van het Edge Script** (spec §9): `ENTRA_AUDIENCE`, `ALLOWED_ORIGINS` (de origin van de app, tijdens de overgang ook die van het Bunny-domein; spec §2), `LICENSE_SIGNING_JWK`, `LOG_PEPPER` (32 random bytes in base64url, bv. `node -e "console.log(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'))"`), `DATABASE_URL`, `DATABASE_TOKEN`. `MELDINGEN_DIENSTSLEUTEL` blijft **leeg** tot de meldingsdienst live gaat (#101); zie [Dienstsleutel van de meldingsdienst](#dienstsleutel-van-de-meldingsdienst).
5. **GitHub**: environment `license-api-production`, beperkt tot `main` ("Deployment branches and tags" → "Selected branches and tags" → exact één regel: de branch `main`, geen patroon), met het environment-secret `BUNNY_LICENSE_API_DEPLOY_KEY`. De workflow controleert die beperking vóór de deploysleutel en stopt anders (`scripts/controleer-environment.mjs`, #96), maar dat is een tripwire, geen grens. **Manueel te controleren**, want CI kan het niet lezen: de deploysleutel staat als environment-secret en **niet** als repo-secret. Stel ook **branch protection op `main`** in ([werkwijze, "Branch protection op main"](../../docs/werkwijze.md#branch-protection-op-main)): de beperking tot `main` en de rollback naar een voorouder van `main` beschermen alleen iets als `main` enkel gereviewde code bevat. Repo-variabelen `BUNNY_LICENSE_API_SCRIPT_ID` en eventueel `LICENSE_API_URL`. De scope van de deploysleutel is open vraag 4: is het een account-API-sleutel, dan beslist de PO eerst (register, uitzondering GitHub).
6. **Te verifiëren bij Bunny** vóór de eerste deploy, en zo nodig aan te passen in `src/index.ts` en `scripts/bunny-edge-script.sh` (in de root van de repo):
   - hoe de runtime een handler registreert (we gebruiken `globalThis.Bunny.v1.serve`, **niet** de SDK van esm.sh: dat is code van een CDN);
   - hoe variabelen binnenkomen (`process.env` of `Deno.env`);
   - welke header het IP van de client draagt (we lezen `CDN-ClientIP`; een header die de client zelf kan zetten, zoals `X-Forwarded-For`, mag niet);
   - de endpoints `/compute/script/{id}/code` en `/compute/script/{id}/publish` van de Bunny-API.
7. **Record-test** (één keer, en opnieuw na elke wijziging aan de environment): "Run workflow" op `main` met **recordtest** aangevinkt. Zie [Deployment-records](#deployment-records). Faalt die, dan zou ook elke deploy falen: eerst oplossen.
8. Pas daarna, en pas als E1 tot en met E5 voor Bunny in het register op ✅ staan, zet de PO `LICENTIE_API_LIVEGANG_KLAAR` op `ja`.

## Deploy

Automatisch bij een push op `main` die `services/license-api/**`, `packages/license/**` of de lockfile raakt, of manueel met "Run workflow" zonder invoer ([`deploy-license-api.yml`](../../.github/workflows/deploy-license-api.yml)). De workflow:

1. draait audit, lint, alle tests en de privacy-guard;
2. bouwt de bundel en controleert ze (alleen `api.binnenzak.be` en `login.microsoftonline.com`, geen `eval`, geen `node:`-imports);
3. bewaart de code die nu live staat;
4. uploadt en publiceert de nieuwe bundel;
5. draait de smoketest (`scripts/smoketest.mjs`, spec §8.3) tegen `LICENSE_API_URL`;
6. faalt de smoketest, dan zet hij de bewaarde code terug en wordt hij rood.

CI krijgt nooit de databasegegevens, `LICENSE_SIGNING_JWK` of `LOG_PEPPER`. Migraties past de API zelf toe bij het eerste request van een isolate.

## Rollback

"Run workflow" op `main` met de invoer **commit** = de volledige SHA (40 tekens) van een eerdere commit op `main`. De workflow stopt als die commit geen voorouder van `main` is, of als het de huidige `main` zelf is (`scripts/kies-commit.sh`): voor de nieuwste code laat je de invoer leeg. Hij stopt ook als die commit **nooit geslaagd gedeployd** werd: alleen een commit met een deployment-record (zie [Deployment-records](#deployment-records)) met status `success` mag (`scripts/controleer-rollback-doel.mjs`, #96). De workflow maakt dat record zelf bij elke deploy en zet het pas na de smoketest op `success`. Kies dus een commit uit de lijst van geslaagde deploys: `gh api --paginate "repos/<repo>/deployments?environment=license-api-production&task=license-api-upload" --jq '.[] | [.id, .payload.commit, .created_at] | @tsv'`. Opgelet: de kolom "commit" in de UI van Environments toont de HEAD van `main` bij de deploy, niet de gedeployde commit; die staat in `payload.commit`. Hij bouwt en test die commit en deployt ze met dezelfde smoketest. `npm audit` blokkeert ook een rollback bij een advisory (high of hoger) in de productie-dependencies en bij malware in eender welke dependency (`scripts/audit-rollback.mjs`). Alleen een gewone critical in een dev-dependency geeft een waarschuwing: zo'n advisory van vandaag mag een rollback bij een incident niet tegenhouden. Plan daarna een fix-forward. Stopt de audit de rollback, kies dan een nog oudere commit of zet het Edge Script uit (hieronder).

### Deployment-records

De rollbackcontrole steunt op records die de workflow zelf maakt (GitHub Deployments):

- environment `license-api-production`, task `license-api-upload`, **ref `main`**;
- de echt gedeployde commit in **`payload.commit`**. Het veld `sha` is de HEAD van `main` bij het aanmaken en zegt bij een rollback dus niets.

Waarom ref `main` en niet de SHA (review van #96): de environment is beperkt tot de branch `main`, en een SHA als ref valt niet onder die regel. GitHub kan zo'n record weigeren met een 422, en dan zou elke deploy stoppen vóór de upload.

**Vóór de livegang nagaan** (Setup stap 7): "Run workflow" op `main` met **recordtest** aangevinkt. De job `record-test` maakt een record zoals de deploy (met task `license-api-recordtest`, dat nooit als rollbackdoel telt), zet het op `success`, leest het terug langs de weg van de rollbackcontrole en verwijdert het. Geen deploy, geen environment-job, geen deploysleutel, ook als de poort dicht is. Daarna is de **eerste echte deploy** (workflow_dispatch zonder invoer, na het openen van de poort) de end-to-end-test: kijk na of er een record met `payload.commit` en status `success` is. Pas dan is een rollback naar die commit mogelijk.

**Bootstrap van het eerste record.** Zonder record is geen enkele rollback mogelijk, ook niet naar een commit die live stond vóór deze controle bestond. Bij de merge van #96 stond de licentie-API nog niet live (de poort was dicht), dus normaal is er niets te bootstrappen: de eerste deploy maakt het eerste record. Staat er toch een commit live zonder record (bv. een manuele upload), dan maakt een beheerder met schrijfrechten het record met de hand, pas nadat hij in het dashboard van Bunny heeft nagegaan dat die code echt live stond en werkte:

```sh
SHA=<volledige SHA van de commit die live stond>
id="$(jq -n --arg commit "$SHA" '{ref: "main", environment: "license-api-production", task: "license-api-upload", auto_merge: false, required_contexts: [], production_environment: true, payload: {commit: $commit}, description: "licentie-API (bootstrap)"}' \
  | gh api --method POST "repos/<repo>/deployments" --input - --jq .id)"
gh api --method POST "repos/<repo>/deployments/$id/statuses" -f state=success -f description="Bootstrap: manueel nagegaan"
```

Een rollback blijft daarna beperkt tot een strikte voorouder van `main`. Noteer elke bootstrap in de PR of het incident, want een manueel record is precies wat de controle anders tegenhoudt.

- Een rollback raakt de database niet. Daarom zijn migraties **alleen additief** (test T11): oudere code werkt met het nieuwere schema. Een migratie die iets verwijdert of hernoemt, is verboden zolang een vorige versie nog terug moet kunnen.
- Is de API zelf het probleem en helpt geen eerdere commit: zet het Edge Script uit in het dashboard van Bunny. De apps werken dan verder op hun gecachete token (7 dagen plus 14 dagen gratie, spec licentietoken §5).

## Dienstsleutel van de meldingsdienst

`GET /v1/intern/staffels` (spec §4.7, ADR-0013) geeft per tenant alleen aggregaten: staffel, grens, aantal actieve gebruikers en de staffelstatus. De meldingsdienst (#101) haalt dat dagelijks op en mailt; de API zelf verstuurt niets. Authenticatie gebeurt met een gedeeld secret, niet met Entra.

- **Aanmaken:** 32 random bytes in base64url, met hetzelfde commando als `LOG_PEPPER` (maar een **andere** waarde: gelijk aan `LOG_PEPPER` geldt als ongeldig). Zet de waarde als secret `MELDINGEN_DIENSTSLEUTEL` in het Edge Script **en** in de meldingsdienst. Nergens anders: niet in de repo, niet in CI.
- **Niet gezet of ongeldig:** alleen dit endpoint geeft `503`; de rest van de API werkt door. Bij een ongeldige waarde staat er één logregel met alleen de naam (`{"cfg":"MELDINGEN_DIENSTSLEUTEL"}`).
- **Rotatie (manueel):** maak een nieuwe sleutel, zet ze eerst in de API en meteen daarna in de meldingsdienst. Tussen de twee stappen krijgt de meldingsdienst `401`; hoogstens één dagelijkse run valt weg en de volgende haalt het in. Roteer meteen bij een vermoeden van een lek.
- **Impact van een lek:** wie de sleutel heeft, ziet per tenant (interne `tenants.id`, niet de Entra-`tid`) de staffel en het aantal actieve gebruikers, van **alle** tenants. Geen namen, geen `oid`'s, geen seats, geen audit (aanvaard in ADR-0013). Hoogstens 60 requests per uur per sleutel.
- Een `Origin`-header of een preflight geeft altijd `403`: het endpoint is alleen voor server naar server.

## Sleutelbeheer

De tekensleutel is ES256 (P-256). De publieke helft staat in `packages/license/jwks.json` (meegebouwd in app én API), de privéhelft alleen als secret `LICENSE_SIGNING_JWK` in het Edge Script.

**Eerste sleutel of rotatie** (spec licentietoken §4.3), lokaal op de machine van de beheerder:

```sh
node services/license-api/scripts/sleutel-maken.mjs bz-2027-01 ~/bz-2027-01.prive.jwk > bz-2027-01.publiek.jwk
```

1. Voeg de publieke JWK toe aan `packages/license/jwks.json` (PR, review, merge). Laat de vorige sleutel staan zolang er apps zijn die alleen die kennen.
2. Wacht tot de nieuwe app-versie uitgerold is: een app vertrouwt alleen sleutels uit haar eigen bundel.
3. Plak de inhoud van het privébestand in het secret `LICENSE_SIGNING_JWK` van het Edge Script, en **wis het bestand** (`shred -u` of vergelijkbaar).
4. Deploy (of wacht op de volgende). De API controleert bij het starten dat `kid`, `x` en `y` van de privésleutel in de meegebouwde JWKS staan en dat een proefhandtekening klopt; anders geeft `POST /v1/token` `503` en faalt de smoketest.

Het script schrijft de privé-JWK nooit naar stdout en overschrijft nooit een bestaand bestand. Noodrotatie bij een gelekte sleutel: spec licentietoken §4.3.

## Privacy en beveiliging in het kort

- Geen namen, e-mailadressen, IP-adressen of inhoud in de database (tests P1, P2, P5). Gebruikers zijn hun `oid`.
- Het Entra-token wordt nooit gelogd, bewaard of doorgestuurd; na de validatie bestaan alleen `tid`, `oid`, `roles` en `exp` nog (P4).
- Eén logregel per request met alleen `t`, `m`, `r` (routesjabloon), `s`, `ms` en een HMAC van de tenant (P3).
- Strikte requests: geen body of `{}`, alleen de queryparameters uit de OpenAPI; alles anders is `400` (S1 tot S13).
- Geen eigen cryptografie: RSA-verificatie, ECDSA-tekenen, HMAC en random-ID's via WebCrypto. Zelfgeschreven is alleen formaatcode (JWT-delen, base64url uit `@binnenzak/license`). Dat vraagt een menselijke security-review (tier kritiek), met extra aandacht voor E13 tot E15.

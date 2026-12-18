# Leveranciersregister

> Elke externe dienst die binnenzak gebruikt, getoetst aan [ADR-0010](../adr/0010-europese-leveranciers.md). Een nieuwe leverancier komt pas in gebruik na een toets in dit register. **Wat niet aantoonbaar is, geldt als niet voldaan.**
>
> Legende: ✅ aangetoond · ⏳ te verifiëren · ❌ niet voldaan · – niet van toepassing

## Criteria

| # | Criterium |
|---|---|
| E1 | Juridische entiteit en hoofdzetel in de EU/EER, zonder moederbedrijf of controlerende aandeelhouder buiten de EU/EER |
| E2 | Geen entiteit buiten de EU/EER met toegang tot de dienst, de gegevens of de beheeromgeving |
| E3 | Verwerking enkel in de EU/EER (ook CDN, edge, logs, back-ups) |
| E4 | Subverwerkers voldoen aan E1–E3, of hebben aantoonbaar geen toegang |
| E5 | Contract en verwerkersovereenkomst onder het recht van een EU-lidstaat |

## Leveranciers die gegevens of uitgeleverde code verwerken

| Leverancier | Rol | Wat ziet de leverancier? | E1 | E2 | E3 | E4 | E5 | Status |
|---|---|---|---|---|---|---|---|---|
| **Bunny.net** (BunnyWay d.o.o., SI) | Hosting van de app (Storage en CDN). Mogelijk ook de licentie-API (Edge Scripting en Database) | IP-adressen en requests. Bij de API: pseudonieme ID's en tenant-ID's | ⏳ Sloveense d.o.o. Investeerders Runa Capital en Capital Genetics (2022): geen controlerend belang? | ⏳ er duikt een vermelding "bunnynet inc" op: bestaat er een entiteit buiten de EU met toegang? | ⏳ CDN: ✅ routingfilter EU/EER **aan**, opslag in Falkenstein (DE) (2026-12-14). Logging: **uit** (besluit PO 2026-12-14; omzetten van geanonimiseerd vóór de eerste upload, [`bunny.md` §0](../hosting/bunny.md)). Edge Scripting en Database: nog te bevestigen | ⏳ [lijst van subverwerkers](https://bunny.net/gdpr/) nakijken | ⏳ | **Gekozen** (2026-12-14). De antwoorden op de vragen hieronder worden nog verwerkt. Bij een negatief antwoord op 1, 3 of 4 volgt een nieuwe beslissing |
| **Scaleway** (Scaleway SAS, FR, Iliad-groep) | Terugval voor de app en de licentie-API | idem | ⏳ | ⏳ | ⏳ (Paris en Amsterdam) | ⏳ | ⏳ | **Terugval** |
| **Vimexx** (NL) | Domeinregistrar voor `binnenzak.be` en andere domeinen | WHOIS-gegevens (die van ons) | ⏳ Nederlandse onderneming. Eigendomsstructuur nakijken | ⏳ | – | – | ⏳ algemene voorwaarden en verwerkersovereenkomst | **Gekozen** (2026-12-14) ([#34](https://github.com/TimVanOnckelen/binnenzak/issues/34)) |
| **Vimexx** (NL) | DNS voor onze domeinen. `app.` en later `api.` verwijzen via een CNAME naar Bunny | DNS-opvragingen (meestal van resolvers, niet van eindgebruikers) | ⏳ | ⏳ | ⏳ waar staan de nameservers? | ⏳ | ⏳ | **Gekozen** (2026-12-14). Geen Bunny DNS, waardoor vraag 3 aan Bunny voor DNS vervalt |
| **Mailgun** (Sinch AB, SE; dienst door Mailgun Technologies, Inc., VS) | Kandidaat voor de staffelmails (ADR-0013), voorkeur van de PO | E-mailadressen en namen van de facturatiecontacten, de inhoud van de mail | ⏳ Sinch AB (SE) | ⏳ **Waarschijnlijk niet voldaan:** de dienst wordt uitgebaat door een Amerikaanse entiteit. Schriftelijk laten bevestigen | ⏳ EU-regio (DE en BE) | ⏳ | ⏳ welke entiteit is de contractpartij? | Kandidaat |
| **Scaleway Transactional Email** (FR) | Terugval voor de staffelmails | idem | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | Kandidaat |
| **Brevo** (FR) | Alternatief voor de staffelmails | idem | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | Kandidaat |
| Facturatie (boekhouding) | Facturen en betalingen van organisaties | Gegevens van de klantorganisaties | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | Nog te kiezen |

### Vragen aan Bunny.net (Q-03)

Vraag schriftelijk na, bij voorkeur als bijlage bij de verwerkersovereenkomst:
1. Is BunnyWay d.o.o. de enige contractpartij, en bestaat er een entiteit buiten de EU/EER (bv. "bunnynet inc") die toegang heeft tot de dienst, de klantgegevens, logs of de beheeromgeving, ook voor support?
2. Heeft een aandeelhouder buiten de EU/EER een controlerend belang of zeggenschap?
3. Kunnen **Edge Scripting** en **Bunny Database** beperkt worden tot uitvoering en opslag in de EU/EER? En DNS?
4. Welke logs worden bijgehouden (IP-adressen?), hoe lang, waar, en kunnen ze uitgeschakeld of geanonimiseerd worden?
5. Wie zijn de subverwerkers, waar zitten ze, en hebben colocatieproviders toegang tot gegevens?

**Beslissing (2026-12-14):** we kiezen voor Bunny.net. De vragen blijven verplicht voor de livegang van de licentie-API en voor de DPIA. Is het antwoord op 1, 3 of 4 negatief, dan herbekijken we de keuze (terugval: Scaleway). Voor de statische app volstaan de routingfilters in de EU als minimum.

### Configuratie (2026-12-14)

| Onderdeel | Instelling |
|---|---|
| Storage Zone | `binnenzak`, hoofdregio Falkenstein (DE), geen replicatie buiten de EU, upload via `storage.bunnycdn.com` |
| Pull Zone | `binnenzak.b-cdn.net`, origin = Storage Zone, **routingfilter EU/EER**. Logging **uit**, definitief (besluit PO 2026-12-14; nu nog geanonimiseerd: om te zetten vóór de eerste upload; de deploy uploadt pas als `BUNNY_LIVEGANG_KLAAR` = `ja`, [`bunny.md` §0](../hosting/bunny.md)) |
| Domein | `app.binnenzak.be` → CNAME bij Vimexx |
| Toegang vanuit CI | Alleen het wachtwoord van de Storage Zone (secret `BUNNY_STORAGE_PASSWORD`), **geen** API-sleutel van het account |
| Headers | CSP en security-headers als **Edge Rules** in de Pull Zone, manueel aangemaakt volgens [`docs/hosting/bunny.md`](../hosting/bunny.md). Enige bron: `hosting/security-headers.json`. Na elke deploy vergelijkt CI de live headers ermee. De build zet dezelfde CSP (zonder `frame-ancestors`) ook als meta-tag, als tweede laag als een Edge Rule ontbreekt ([#2](https://github.com/TimVanOnckelen/binnenzak/issues/2)) |
| Cache | `index.html` en `/`: `no-cache`. `/assets/*` (gehashte namen): een jaar, `immutable`. De rest: 5 minuten. Geen purge vanuit CI (geen API-sleutel) |
| Deploy | `.github/workflows/deploy.yml`, alleen vanaf `main` (controle in de workflow, afgedwongen door de environment `production` beperkt tot `main`), upload met `curl` naar de Storage API (geen action van een derde) |
| Pull Zone site (voorstel, [#110](https://github.com/TimVanOnckelen/binnenzak/issues/110), nog niet ingesteld) | Aparte Storage Zone en Pull Zone `binnenzak-site` voor de publieke website `binnenzak.be` (ADR-0014 punt 4): **routingfilter EU/EER**, logging **uit**, permanente logopslag uit, Optimizer uit, Force SSL aan. Headers als Edge Rules uit `hosting/site-security-headers.json`; `www.binnenzak.be` → 301 naar de apex met een Edge Rule in dezelfde Pull Zone. Upload alleen met het wachtwoord van die Storage Zone (secret `BUNNY_SITE_STORAGE_PASSWORD`, environment `site-production`), achter de poort `BUNNY_SITE_LIVEGANG_KLAAR` ([`bunny.md` §10](../hosting/bunny.md)). ⏳ Open voor de PO ([#102](https://github.com/TimVanOnckelen/binnenzak/issues/102)): DNS van de apex, de uitbreiding van de uitzondering voor Let's Encrypt naar `binnenzak.be` en `www.binnenzak.be`, en een mailprovider voor het contactadres (spec website §6.4). Geen nieuwe leverancier |

### Configuratie van de licentie-API (voorstel, [#18](https://github.com/TimVanOnckelen/binnenzak/issues/18), nog niet ingesteld)

Spec: [`licentie-api.md`](licentie-api.md) §8 en §9. Setup en sleutelbeheer: [`services/license-api/README.md`](../../services/license-api/README.md). Niets hiervan gaat live zolang de repo-variabele `LICENTIE_API_LIVEGANG_KLAAR` niet exact `ja` is. De PO zet die pas als Bunny **alle** vragen hierboven (1 tot 5) schriftelijk positief beantwoord heeft en de rij van Bunny in de tabel *Leveranciers die gegevens of uitgeleverde code verwerken* voor **E1 tot en met E5** ✅ toont, en deze tabel dat bevestigt. Waarom de volledige toets: de API verwerkt licentiegegevens (tenant-ID's en pseudonieme `oid`'s), dus een gedocumenteerde uitzondering is uitgesloten (ADR-0010, regel 3).

| Onderdeel | Instelling |
|---|---|
| Rol | Licentie-API (controlevlak, ADR-0005) als **Edge Script** met **Bunny Database**. Ziet: tenant-ID's en pseudonieme gebruikers-ID's (Entra `oid`), seats, abonnementen en een audit-log. **Geen** namen, e-mailadressen, inhoud of IP-adressen in de database (spec §5.2); het IP komt wel binnen als deel van het request (zie Logging) |
| Edge Scripting | ⏳ uitvoering in de EU/EER (vraag 3). ⏳ wat de runtime zelf logt, waar en hoe lang (vraag 4). ⏳ of `eval` toegelaten is (spec open vraag 6; de API gebruikt het niet) |
| Bunny Database | ⏳ algemene beschikbaarheid, clientprotocol, `STRICT` en `ON CONFLICT … DO UPDATE`, opslag in de EU/EER (vraag 3, spec open vraag 3). Tot dan bestaat er geen databaseclient in de code en geeft de API 503. Terugval: Scaleway, met dezelfde repository-interface |
| Pull Zone | Een aparte Pull Zone voor `api.binnenzak.be` → Edge Script. **Routingfilter EU/EER**, logging **uit** (zoals voor de app, B-23), HTTPS geforceerd. Geen Edge Rules nodig: de API zet haar eigen headers (spec §2) |
| Domein | `api.binnenzak.be` → CNAME bij Vimexx. ⏳ Het TLS-certificaat komt, zoals bij de app, van Let's Encrypt via Bunny: de uitzondering hieronder noemt alleen `app.binnenzak.be` en moet door de PO uitgebreid worden |
| Secrets in het Edge Script | `LICENSE_SIGNING_JWK`, `LOG_PEPPER`, `DATABASE_URL`, `DATABASE_TOKEN`. Variabelen: `ENTRA_AUDIENCE`, `ALLOWED_ORIGINS`. Manueel ingesteld, **nooit** in CI of in de repo |
| Netwerk vanuit de API | Alleen `login.microsoftonline.com` (publieke JWKS van Entra) en de database. CI controleert de bundel op andere domeinen |
| Toegang vanuit CI | Secret `BUNNY_LICENSE_API_DEPLOY_KEY` (environment `license-api-production`, beperkt tot `main`), alleen om de code van het script te uploaden en te publiceren. ⏳ Bestaat er een sleutel die alleen dit ene script kan bijwerken (spec open vraag 4)? Zo niet, dan is het een account-API-sleutel, die ook de Pull Zones kan wijzigen. Dat verruimt "de deploy-secrets zijn beperkt tot de upload" bij GitHub hieronder, en vraagt eerst een beslissing van de PO |
| Deploy en rollback | `.github/workflows/deploy-license-api.yml`, alleen vanaf `main`, achter de poort. Rollback naar een eerdere commit op `main` via `workflow_dispatch`; automatische rollback als de smoketest faalt |

## Gedocumenteerde uitzonderingen

Alleen voor leveranciers die **geen klantgegevens, metadata van eindgebruikers of licentiegegevens** zien (ADR-0010, regel 3). **Aanvaard door de product owner op 2026-12-14.** Herziening: jaarlijks.

| Leverancier | Rol | Waarom een uitzondering | Maatregelen | Herzien |
|---|---|---|---|---|
| **GitHub** (Microsoft, VS) | Code, issues, CI, releases en dependency-updates (Dependabot) | Alleen broncode (die is publiek onder de FSL) en issues. Geen klantdata | De issue-formulieren waarschuwen voor cliëntgegevens. Reproduceerbare builds met gepubliceerde checksums ([#6](https://github.com/TimVanOnckelen/binnenzak/issues/6)), zodat iedereen kan nagaan dat de uitgeleverde code overeenkomt met de bron. Dependabot draait binnen GitHub en ziet alleen de manifesten en lockfile. De deploy-secrets zijn beperkt tot de upload | 2027-12 |
| **Anthropic** (VS) | Claude-agents en de code-review in CI | Ziet alleen code, issues en PR's. Geen klantdata | `CLAUDE.md` verbiedt klantdata in de repo. Er komt nooit data van gebruikers in prompts | 2027-12 |
| **Let's Encrypt** (ISRG, VS) | TLS-certificaat voor `app.binnenzak.be`, aangevraagd via Bunny | Alleen de domeinnaam (ACME, Certificate Transparency). Geen klantgegevens en geen metadata van eindgebruikers | Uitzondering aanvaard door de PO op 2026-12-14. Het certificaat wordt automatisch vernieuwd. Een Europese CA blijft mogelijk als een klant dat eist | 2027-12 |
| **npm-registry** (GitHub/Microsoft, VS) | Dependencies bij de build | Alleen bij het bouwen. Gebruikers maken geen contact | Lockfile, `npm ci` en een dependency-audit in CI. Niets laden vanaf een CDN in productie | 2027-12 |
| **Playwright-browserdownloads** (Microsoft, VS: `playwright.azureedge.net` en opvolgers) | WebKit (en zo nodig Firefox) voor de e2e-tests in CI | Alleen in CI, een testbrowser. Geen klantgegevens, geen metadata van eindgebruikers; gebruikers maken geen contact. Aanvaard door de PO op 2026-12-15 (B-52) | Alleen in de CI-job, versie vastgezet via de Playwright-versie in de lockfile, nooit in productie of in de build-output | 2027-12 |
| **Ubuntu-pakketbronnen op de CI-runner** (Canonical, VK, via de Azure-mirror van GitHub) | Systeembibliotheken voor WebKit (`npx playwright install --with-deps webkit`) in de e2e-job | Alleen in CI, `apt-get` van open-sourcepakketten. Geen klantgegevens, geen inhoud, geen metadata van eindgebruikers; gebruikers maken geen contact | ⏳ **Voorgesteld** ([#31](https://github.com/TimVanOnckelen/binnenzak/issues/31)): de PO bevestigt of dit onder B-52 en ADR-0010 valt. Alleen in de CI-job, nooit in productie of in de build-output. Zonder deze bron start WebKit niet op de runner | 2027-12 |

## Bewust niet gekozen

| Leverancier | Waarom niet | Datum |
|---|---|---|
| **Cloudflare** (VS) | Faalt op E1 en E2 (Amerikaans bedrijf, CLOUD Act), ook met de Data Localization Suite. Als proxy ziet Cloudflare elk request van eindgebruikers, dus een uitzondering is niet mogelijk. Een proxy kan bovendien scripts injecteren (ADR-0001). DNS, CDN en DDoS-bescherming komen van Vimexx en Bunny | 2026-12-14 |
| **Vercel** (VS) | Faalt op E1 en E2. Verhuis naar Bunny in [#2](https://github.com/TimVanOnckelen/binnenzak/issues/2): **uit de CI gehaald** (deploy naar Bunny). Het project, alle deployments (ook de previews op `*.vercel.app`) en de secrets `VERCEL_*` worden verwijderd **uiterlijk op 2026-12-31**, als voorwaarde om #2 af te sluiten ([`bunny.md` §8](../hosting/bunny.md)). Geen terugval naar Vercel | 2026-12-14 |

## Buiten scope (eigen keuze van de klant)

| Dienst | Waarom buiten scope |
|---|---|
| Microsoft 365 / Entra ID / Graph | De eigen tenant van de klantorganisatie, onder hun contract met Microsoft. Benoemd in de DPIA ([#32](https://github.com/TimVanOnckelen/binnenzak/issues/32)) |
| Google Workspace | Idem (na de pilot) |

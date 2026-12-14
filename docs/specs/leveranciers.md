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
| **Vimexx** (NL) | Domeinregistrar voor `binnenzak.be` en andere domeinen | WHOIS-gegevens (die van ons) | ⏳ Nederlandse onderneming. Eigendomsstructuur nakijken | ⏳ | – | – | ⏳ algemene voorwaarden en verwerkersovereenkomst | **Gekozen** (2026-12-14) ([#34](https://github.com/TimVanOnckelen/gezinsplan/issues/34)) |
| **Vimexx** (NL) | DNS voor onze domeinen. `app.` en later `api.` verwijzen via een CNAME naar Bunny | DNS-opvragingen (meestal van resolvers, niet van eindgebruikers) | ⏳ | ⏳ | ⏳ waar staan de nameservers? | ⏳ | ⏳ | **Gekozen** (2026-12-14). Geen Bunny DNS, waardoor vraag 3 aan Bunny voor DNS vervalt |
| Facturatie en mail | Facturen en contact met organisaties | Gegevens van de klantorganisaties | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | Nog te kiezen |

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
| Headers | CSP en security-headers als **Edge Rules** in de Pull Zone, manueel aangemaakt volgens [`docs/hosting/bunny.md`](../hosting/bunny.md). Enige bron: `hosting/security-headers.json`. Na elke deploy vergelijkt CI de live headers ermee. De build zet dezelfde CSP (zonder `frame-ancestors`) ook als meta-tag, als tweede laag als een Edge Rule ontbreekt ([#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2)) |
| Cache | `index.html` en `/`: `no-cache`. `/assets/*` (gehashte namen): een jaar, `immutable`. De rest: 5 minuten. Geen purge vanuit CI (geen API-sleutel) |
| Deploy | `.github/workflows/deploy.yml`, alleen vanaf `main` (controle in de workflow, afgedwongen door de environment `production` beperkt tot `main`), upload met `curl` naar de Storage API (geen action van een derde) |

## Gedocumenteerde uitzonderingen

Alleen voor leveranciers die **geen klantgegevens, metadata van eindgebruikers of licentiegegevens** zien (ADR-0010, regel 3). **Aanvaard door de product owner op 2026-12-14.** Herziening: jaarlijks.

| Leverancier | Rol | Waarom een uitzondering | Maatregelen | Herzien |
|---|---|---|---|---|
| **GitHub** (Microsoft, VS) | Code, issues, CI, releases en dependency-updates (Dependabot) | Alleen broncode (die is publiek onder de FSL) en issues. Geen klantdata | De issue-formulieren waarschuwen voor cliëntgegevens. Reproduceerbare builds met gepubliceerde checksums ([#6](https://github.com/TimVanOnckelen/gezinsplan/issues/6)), zodat iedereen kan nagaan dat de uitgeleverde code overeenkomt met de bron. Dependabot draait binnen GitHub en ziet alleen de manifesten en lockfile. De deploy-secrets zijn beperkt tot de upload | 2027-12 |
| **Anthropic** (VS) | Claude-agents en de code-review in CI | Ziet alleen code, issues en PR's. Geen klantdata | `CLAUDE.md` verbiedt klantdata in de repo. Er komt nooit data van gebruikers in prompts | 2027-12 |
| **Let's Encrypt** (ISRG, VS) | TLS-certificaat voor `app.binnenzak.be`, aangevraagd via Bunny | Alleen de domeinnaam (ACME, Certificate Transparency). Geen klantgegevens en geen metadata van eindgebruikers | Uitzondering aanvaard door de PO op 2026-12-14. Het certificaat wordt automatisch vernieuwd. Een Europese CA blijft mogelijk als een klant dat eist | 2027-12 |
| **npm-registry** (GitHub/Microsoft, VS) | Dependencies bij de build | Alleen bij het bouwen. Gebruikers maken geen contact | Lockfile, `npm ci` en een dependency-audit in CI. Niets laden vanaf een CDN in productie | 2027-12 |

## Bewust niet gekozen

| Leverancier | Waarom niet | Datum |
|---|---|---|
| **Cloudflare** (VS) | Faalt op E1 en E2 (Amerikaans bedrijf, CLOUD Act), ook met de Data Localization Suite. Als proxy ziet Cloudflare elk request van eindgebruikers, dus een uitzondering is niet mogelijk. Een proxy kan bovendien scripts injecteren (ADR-0001). DNS, CDN en DDoS-bescherming komen van Vimexx en Bunny | 2026-12-14 |
| **Vercel** (VS) | Faalt op E1 en E2. Verhuis naar Bunny in [#2](https://github.com/TimVanOnckelen/gezinsplan/issues/2): **uit de CI gehaald** (deploy naar Bunny). Het project, alle deployments (ook de previews op `*.vercel.app`) en de secrets `VERCEL_*` worden verwijderd **uiterlijk op 2026-12-31**, als voorwaarde om #2 af te sluiten ([`bunny.md` §8](../hosting/bunny.md)). Geen terugval naar Vercel | 2026-12-14 |

## Buiten scope (eigen keuze van de klant)

| Dienst | Waarom buiten scope |
|---|---|
| Microsoft 365 / Entra ID / Graph | De eigen tenant van de klantorganisatie, onder hun contract met Microsoft. Benoemd in de DPIA ([#32](https://github.com/TimVanOnckelen/gezinsplan/issues/32)) |
| Google Workspace | Idem (na de pilot) |

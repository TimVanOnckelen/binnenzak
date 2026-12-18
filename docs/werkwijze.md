# Werkwijze: bouwen met agents

> Hoe issues van idee tot gemergde PR gaan. De juiste agent op het juiste niveau doet het werk, en alles wordt gereviewd.

## Overzicht

```mermaid
flowchart LR
  I[Issue<br/>met tier-label] --> T{tier}
  T -- mens --> M[Mens<br/>juridisch/zakelijk]
  T -- klein --> K[klusjes<br/>haiku]
  T -- standaard --> B[bouwer<br/>sonnet]
  T -- kritiek / spec --> A[architect<br/>opus<br/>spec + plan]
  A -- ADR-conflict --> M2[Mens beslist<br/>nieuwe ADR]
  A --> BK[bouwer-kritiek<br/>opus]
  K & B & BK --> R[Reviews in parallel<br/>code · privacy · a11y]
  R --> V[Verifier<br/>probeert te weerleggen]
  V -- bevestigde problemen --> F[Fix-ronde<br/>max. 2]
  F --> R
  V -- schoon --> P[Draft-PR]
  P --> H[Menselijke review<br/>+ merge]
```

## Tiers

| Label | Wie bouwt | Model | Wanneer |
|---|---|---|---|
| `tier:klein` | `klusjes` | Haiku | Tekst, hint, kleine UI-fix, code verwijderen. Raakt **nooit** opslag, netwerk, versleuteling of licenties. |
| `tier:standaard` | `bouwer` | Sonnet | De meeste features en UI-werk. |
| `tier:kritiek` | `architect` en daarna `bouwer-kritiek` | Opus | Bestandsformaat, versleuteling, licentie-API/JWT, SSO, samenvoegen, gedeelde modus, CSP/hosting. Altijd eerst een plan of spec. |
| `tier:mens` | een mens | – | Juridisch, zakelijk en merk. Agents mogen hooguit een eerste versie schrijven. |

Het label `spec` laat de architect altijd eerst een spec schrijven, ongeacht de tier.

## Reviewers

Elke wijziging krijgt **minstens twee reviews**, ook een "kleine":

| Reviewer | Model | Altijd? | Kijkt naar |
|---|---|---|---|
| `code-reviewer` | Sonnet | ja | Correctheid, tests, ADR-conformiteit, Definition of Done |
| `privacy-reviewer` | Opus | ja | Kernbelofte (ADR-0001), netwerk, opslag, logs, crypto, tokens, scopes |
| `a11y-reviewer` | Sonnet | bij UI | WCAG 2.2 AA (B-09) |

**Verificatie:** een aparte sceptische agent probeert elke blokkerende of belangrijke bevinding te weerleggen. Alleen wat overeind blijft, wordt gefixt. Dat voorkomt dat de bouwer achter valse alarmen aanloopt. Een bevinding zonder oordeel blijft staan: liever een fix te veel dan een gemist lek. Kleine opmerkingen komen in de PR, maar sturen geen fix-ronde aan.

**Fix-rondes:** maximaal 2. Blijven er daarna problemen open, dan stopt de workflow met de status "mens nodig".

**Opschalen in plaats van stoppen:**
- Stopt `klusjes` omdat het issue groter of gevoeliger blijkt, dan neemt `bouwer` (Sonnet) het over.
- Gaat een te fixen bevinding over privacy, of is de tier `klein`, dan fixt `bouwer-kritiek` (Opus).
- Een probleem dat al op `main` bestond en buiten de scope valt, lost de fixer niet op in dezelfde PR. Hij stelt een apart issue voor (zoals #51, gevonden bij #5).

**Gerichte hercontrole:** vanaf ronde 2 reviewen alleen de domeinen met open bevindingen, plus altijd de privacy-reviewer. Ze kijken enkel naar de fix-commits. Dat houdt de kost beperkt: de eerste proefrit (#5, tier klein) kostte 19 agents door 3 volledige reviewrondes.

## Menselijke poorten

Een agent beslist nooit over deze vier zaken:
1. **ADR-conflicten.** De architect schrijft een voorstel, een mens beslist.
2. **Mergen.** PR's zijn altijd draft. Een mens reviewt en merget.
3. **`tier:kritiek`.** De PR vraagt expliciet een menselijke review van de privacy- en securitykeuzes.
4. **`tier:mens`-issues** worden niet door agents opgepakt.

## CI en kosten (B-69)

Zolang de repo privé is, kost GitHub Actions per minuut. Daarom:

- **Draft-PR's krijgen geen CI.** Controleer tijdens het werken lokaal met `scripts/lokale-ci.sh <branch>`. Dat draait dezelfde stappen als `ci.yml` (lint, tests, privacy-guard, build, headers, audit, reproduceerbare build en e2e) in een schone worktree.
- **Zet een PR pas op "ready for review" als de lokale run groen is.** Dan draait CI één keer. Push daarna alleen nog wat nodig is.
- **Na de merge draait er geen CI op `main`.** `deploy.yml` doet vóór de upload zijn eigen controles, en deployt alleen als de app of haar afhankelijkheden veranderen.
- **Een PR die alleen documentatie raakt** (`docs/`, `.ideeen/`, Markdown), start geen CI.
- **Is het Actions-budget op,** dan mag een PR gemerged worden na een volledig groene lokale run. Vermeld dat in de PR.

## Branch protection op main

Een mens stelt dit in (repo → Settings → Rules → Rulesets, of Branches → Branch protection rule), nooit een agent: een agent wijzigt geen repo-instellingen. Op `main`:

- **verplichte statuschecks:** de jobs `controle`, `audit`, `reproduceerbaar` en `e2e` uit [`ci.yml`](../.github/workflows/ci.yml);
- **"Require branches to be up to date before merging"**: de checks draaien op de code zoals ze na de merge op `main` staat;
- **een pull request verplicht**, met minstens **1 goedkeuring** (een mens; agents mergen nooit, zie hierboven);
- **geen force-push** en **geen verwijderen** van `main`;
- **ook voor beheerders** (geen bypass, ook niet voor admins).

**Waarom:** verschillende beveiligingen steunen erop dat `main` alleen gereviewde code bevat die door CI ging:
- de environment `license-api-production` (en die van de app) is beperkt tot `main`; wat op `main` staat, krijgt dus de deploysleutel (spec licentie-API §8.1, #96);
- een rollback van de licentie-API mag alleen naar een strikte voorouder van `main` die eerder geslaagd gedeployd werd (spec licentie-API §8.2, #96);
- de privacy-guard en de audit in CI beschermen de regel van [ADR-0001](adr/0001-local-first-geen-inhoud-op-onze-servers.md) alleen als ze niet overgeslagen kunnen worden.

Zonder deze instelling kan wie schrijfrechten heeft, rechtstreeks op `main` pushen of een force-push doen, en vallen die grenzen weg. Een workflow kan dit niet controleren: `GET /repos/{repo}/branches/main/protection` vraagt `administration: read`, en dat recht kan `GITHUB_TOKEN` niet krijgen. Daarom is het een vinkje in de PR en in deze lijst. Hernoem je een job in `ci.yml`, pas dan ook de verplichte checks aan: een verplichte check die niet meer bestaat, blokkeert elke merge.

## Nieuwe ideeën: de workflow `nieuw-idee`

Een idee wordt pas gebouwd als het een getoetst issue is.

```mermaid
flowchart LR
  ID[Idee<br/>tekst of idee-issue] --> TO{Toets<br/>architect · opus}
  TO -- past --> OD[Opdelen<br/>sonnet]
  TO -- nieuwe beslissing --> ADR[ADR-voorstel<br/>+ beslissingsissue tier:mens] --> OD
  TO -- botst --> ALT{Alternatief dat de<br/>privacy respecteert?}
  ALT -- ja --> OD
  ALT -- nee --> NEE[Afgewezen<br/>met uitleg]
  OD --> KR[Kritische check<br/>opus]
  KR --> CO[Concept in .ideeen/]
  CO -- jouw akkoord --> GH[Issues op GitHub]
  GH --> BI[bouw-issue]
```

1. **Indienen.** Via het GitHub-formulier "💡 Idee of wens" (vraagt naar het probleem, de gegevens en of er iets de browser verlaat), of rechtstreeks als tekst.
2. **Concept maken:** `Run de workflow nieuw-idee met { "issue": 51 }` of `{ "idee": "…" }`. Het resultaat is een concept in `.ideeen/<slug>.md`. Er wordt nog niets op GitHub aangemaakt.
3. **Nakijken.** Lees het concept en pas het eventueel aan in het JSON-bestand.
4. **Aanmaken:** `Run de workflow nieuw-idee met { "concept": ".ideeen/<slug>.json", "bronIssue": 51 }`. Dat maakt de issues of de epic aan, met labels, milestone en afhankelijkheden, en zet een comment op het idee-issue.

Wat de toets kan beslissen:
- **past:** het idee past binnen de aanvaarde ADR's en gaat meteen door naar opdelen.
- **nieuwe beslissing:** de architect schrijft een ADR-voorstel, en het eerste issue is een beslissingsissue met `tier:mens`. De rest wacht daarop.
- **botst met de kernbelofte:** geen botte nee. De workflow werkt een alternatief uit dat de privacy respecteert (zoals architectuur §11), of wijst het idee af met uitleg als er geen alternatief is.

### Checklist: nieuwe app in de suite

Een nieuwe app wordt altijd een epic. Elk punt wordt een deelissue, of de epic vermeldt waarom het niet nodig is:

- [ ] Payload-schema en `schemaVersion` 1 binnen de `.binnenzak`-envelop (ADR-0003), met fixtures
- [ ] Stabiele ID's per onderdeel en regels voor het samenvoegen (ADR-0006)
- [ ] Gebruik van `@binnenzak/core`, `connectors`, `ui` en `license`, zonder eigen opslag of netwerkcode
- [ ] Een tegel in de launcher en een kleur voor de `AppIcon` (koraal, mint, paars of amber, of een nieuwe met contrastcheck)
- [ ] Een licentieclaim `apps` en de staffel- en abonnementslogica
- [ ] Startsjablonen (`kind: "template"`)
- [ ] Een PDF-export die bruikbaar is voor het dossier (B-02)
- [ ] Modus "gedeeld toestel", touch en iPad, toegankelijkheid (WCAG 2.2 AA), i18n
- [ ] End-to-end-tests op Chromium en WebKit
- [ ] Een korte aanvulling op de IT-handleiding en de DPIA (welke gegevens, waar)

## Hoe start je het?

In Claude Code, vanuit deze repo:

```text
Run de workflow bouw-issue met { "issue": 5 }
```

- Met `"pr": true` pusht de workflow de branch en opent hij een draft-PR.
- Met `"basis": "<branch>"` werk je vanaf een andere basisbranch dan `main`.
- Zonder de workflow kan het ook handmatig: "werk issue #5 uit met de agent `klusjes`", en daarna "laat `code-reviewer` en `privacy-reviewer` de diff reviewen".

**Volgorde:** werk per milestone (Fase 0 → 3). Binnen een fase eerst de issues met het label `spec`, want andere issues hangen ervan af.

## Automatische review in GitHub (optioneel)

`.github/workflows/claude-review.yml` laat de code- en privacy-reviewer elke niet-draft PR reviewen, ook PR's die je zelf schreef. Zo zet je het aan:
1. Voeg het secret `ANTHROPIC_API_KEY` toe in de repo-instellingen.
2. Zet de repository-variabele `CLAUDE_REVIEW` op `true`.

## Bestanden

- `CLAUDE.md`: regels en Definition of Done voor elke agent
- `.claude/agents/*.md`: de zeven agents en hun model
- `.claude/workflows/bouw-issue.js`: de orkestratie van het bouwen
- `.claude/workflows/nieuw-idee.js`: van idee naar getoetste issues
- `.github/ISSUE_TEMPLATE/`: formulieren voor ideeën en problemen (met een waarschuwing: geen cliëntgegevens)
- `.github/pull_request_template.md`: het PR-sjabloon
- `.github/workflows/claude-review.yml`: de optionele review in CI

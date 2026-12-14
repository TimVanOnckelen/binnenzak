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

## Menselijke poorten

Een agent beslist nooit over deze vier zaken:
1. **ADR-conflicten.** De architect schrijft een voorstel, een mens beslist.
2. **Mergen.** PR's zijn altijd draft. Een mens reviewt en merget.
3. **`tier:kritiek`.** De PR vraagt expliciet een menselijke review van de privacy- en securitykeuzes.
4. **`tier:mens`-issues** worden niet door agents opgepakt.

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
- `.claude/workflows/bouw-issue.js`: de orkestratie
- `.github/pull_request_template.md`: het PR-sjabloon
- `.github/workflows/claude-review.yml`: de optionele review in CI

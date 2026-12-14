export const meta = {
  name: 'bouw-issue',
  description: 'Bouw een GitHub-issue van binnenzak met de juiste agent-tier, reviews (code, privacy, toegankelijkheid), verificatie en fix-rondes',
  whenToUse: 'Om één issue uit timvanonckelen/binnenzak uit te werken. Args: { issue: <nummer>, basis?: "main", pr?: false, branch?: "<bestaande branch>" }',
  phases: [
    { title: 'Intake', detail: 'issue lezen, tier en scope bepalen' },
    { title: 'Plan', detail: 'architect (opus) voor spec of tier:kritiek' },
    { title: 'Bouw', detail: 'klusjes (haiku), bouwer (sonnet) of bouwer-kritiek (opus)' },
    { title: 'Review', detail: 'code, privacy en toegankelijkheid in parallel' },
    { title: 'Verificatie', detail: 'bevindingen weerleggen voor er gefixt wordt' },
    { title: 'Fix', detail: 'max. 2 fix-rondes' },
    { title: 'Afronden', detail: 'samenvatting, en op vraag een draft-PR' },
  ],
}

// ---------- invoer ----------
const ISSUE = typeof args === 'number' ? args : args && args.issue
if (!ISSUE) throw new Error('Geef een issuenummer mee: { issue: 12 }')
const BASIS = (args && args.basis) || 'main'
const MAAK_PR = Boolean(args && args.pr)
const REPO = 'timvanonckelen/binnenzak'
const MAX_FIXRONDES = 2

// ---------- schema's ----------
const INTAKE = {
  type: 'object',
  properties: {
    titel: { type: 'string' },
    slug: { type: 'string', description: 'korte kebab-case slug, max 5 woorden' },
    tier: { type: 'string', enum: ['klein', 'standaard', 'kritiek', 'mens'] },
    spec: { type: 'boolean', description: 'heeft het label spec' },
    raaktUI: { type: 'boolean' },
    acceptatie: { type: 'array', items: { type: 'string' } },
    adrs: { type: 'array', items: { type: 'string' } },
    samenvatting: { type: 'string' },
  },
  required: ['titel', 'slug', 'tier', 'spec', 'raaktUI', 'acceptatie', 'adrs', 'samenvatting'],
}
const PLAN = {
  type: 'object',
  properties: {
    plan: { type: 'string' },
    adrConflict: { type: 'boolean' },
    voorgesteldeAdr: { type: 'string', description: 'pad van een nieuw ADR-voorstel, of leeg' },
    specPad: { type: 'string', description: 'pad van de spec, of leeg' },
  },
  required: ['plan', 'adrConflict', 'voorgesteldeAdr', 'specPad'],
}
const BOUW = {
  type: 'object',
  properties: {
    branch: { type: 'string' },
    gestopt: { type: 'boolean', description: 'true als je bewust stopte (ADR-schending, te groot, privacyrisico)' },
    reden: { type: 'string' },
    criteriaGehaald: { type: 'array', items: { type: 'string' } },
    criteriaOpen: { type: 'array', items: { type: 'string' } },
    dependencies: { type: 'array', items: { type: 'string' } },
    openPunten: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'gestopt', 'reden', 'criteriaGehaald', 'criteriaOpen', 'dependencies', 'openPunten'],
}
const FIX = {
  type: 'object',
  properties: {
    ...BOUW.properties,
    vorigeHead: { type: 'string', description: 'de uitvoer van `git rev-parse HEAD` VOOR je eerste fix-commit' },
  },
  required: [...BOUW.required, 'vorigeHead'],
}
const BEVINDINGEN = {
  type: 'object',
  properties: {
    bevindingen: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          bestand: { type: 'string' },
          regel: { type: 'number' },
          ernst: { type: 'string', enum: ['blokkerend', 'belangrijk', 'klein'] },
          beschrijving: { type: 'string' },
          scenario: { type: 'string' },
        },
        required: ['bestand', 'ernst', 'beschrijving', 'scenario'],
      },
    },
  },
  required: ['bevindingen'],
}
const OORDELEN = {
  type: 'object',
  properties: {
    oordelen: {
      type: 'array',
      items: {
        type: 'object',
        properties: { index: { type: 'number' }, echt: { type: 'boolean' }, reden: { type: 'string' } },
        required: ['index', 'echt', 'reden'],
      },
    },
  },
  required: ['oordelen'],
}

// ---------- intake ----------
phase('Intake')
const intake = await agent(
  `Lees GitHub-issue #${ISSUE} van ${REPO} met \`gh api repos/${REPO}/issues/${ISSUE}\` (ook de comments: \`gh api repos/${REPO}/issues/${ISSUE}/comments\`).
Bepaal de tier uit het label \`tier:klein\`, \`tier:standaard\`, \`tier:kritiek\` of \`tier:mens\`. Ontbreekt dat label, kies dan zelf:
- kritiek als het issue opslag, versleuteling, licenties, SSO, het bestandsformaat, samenvoegen, CSP of hosting raakt;
- klein als het een kleine tekst- of UI-aanpassing is;
- anders standaard.
Vroege privacycheck: moet er voor dit issue iets de browser verlaten, behalve naar de cloud van de organisatie (nieuw domein, externe dienst, nieuwe dependency met netwerkverkeer)? Zo ja, dan is de tier altijd kritiek.
Had het issue nog geen tier-label, zet het gekozen label dan op het issue: \`gh api repos/${REPO}/issues/${ISSUE}/labels -f "labels[]=tier:<tier>"\`, zodat de keuze zichtbaar is.
Geef de acceptatiecriteria letterlijk terug, plus de ADR's en beslissingen waarnaar het issue verwijst. Zet raaktUI op true als er schermen of componenten wijzigen.`,
  { label: `intake #${ISSUE}`, model: 'haiku', schema: INTAKE },
)
if (!intake) throw new Error('Intake mislukt')
log(`#${ISSUE} "${intake.titel}" → tier ${intake.tier}${intake.spec ? ' + spec' : ''}`)

if (intake.tier === 'mens') {
  return { issue: ISSUE, status: 'niet voor agents', reden: 'Label tier:mens: juridisch of zakelijk werk. Een mens pakt dit op.' }
}

// Een bestaande branch (bv. met een al goedgekeurde spec) kan meegegeven worden: { branch: '...' }.
const BRANCH = (args && args.branch) || `issue-${ISSUE}-${intake.slug}`
const BOUWER = { klein: 'klusjes', standaard: 'bouwer', kritiek: 'bouwer-kritiek' }[intake.tier]
const BOUWMODEL = { klein: 'haiku', standaard: 'sonnet', kritiek: 'opus' }[intake.tier]
const ctx = `Issue #${ISSUE}: ${intake.titel}
Samenvatting: ${intake.samenvatting}
Acceptatiecriteria:
${intake.acceptatie.map((a) => `- ${a}`).join('\n')}
Gerelateerde ADR's en beslissingen: ${intake.adrs.join(', ') || 'geen vermeld'}
Branch: ${BRANCH} (vanaf ${BASIS})`

// ---------- plan ----------
let plan = null
if (intake.tier === 'kritiek' || intake.spec) {
  phase('Plan')
  plan = await agent(
    `${ctx}

Maak het bouwplan voor dit issue. Heeft het issue het label spec, schrijf dan eerst de spec in docs/specs/ en commit die op ${BRANCH}.
Botst het issue met een aanvaarde ADR, schrijf dan een ADR-voorstel (status "Voorgesteld") en zet adrConflict op true.`,
    { label: 'architect', agentType: 'architect', model: 'opus', schema: PLAN },
  )
  if (plan && plan.adrConflict) {
    return {
      issue: ISSUE,
      status: 'wacht op menselijke beslissing',
      reden: `Mogelijk conflict met een ADR. Voorstel: ${plan.voorgesteldeAdr}`,
      plan: plan.plan,
    }
  }
}

// ---------- bouw ----------
phase('Bouw')
let bouw = await agent(
  `${ctx}
${plan ? `\nBouwplan van de architect:\n${plan.plan}\n${plan.specPad ? `Spec: ${plan.specPad}` : ''}` : ''}

Implementeer dit issue op branch ${BRANCH}. Volg de Definition of Done uit CLAUDE.md. Push niet.`,
  { label: `${BOUWER} (${BOUWMODEL})`, agentType: BOUWER, model: BOUWMODEL, schema: BOUW },
)
if (!bouw) throw new Error('Bouwen mislukt')
if (bouw.gestopt && intake.tier === 'klein') {
  // Klein bleek groter of gevoeliger: één tier hoger opnieuw proberen in plaats van te stoppen.
  log(`klusjes stopte (${bouw.reden}) → opschalen naar bouwer (sonnet)`)
  const opnieuw = await agent(
    `${ctx}

De vorige poging (tier klein) stopte met deze reden: ${bouw.reden}
Werk het issue verder af op branch ${BRANCH} (bestaande commits behouden). Volg de Definition of Done uit CLAUDE.md. Push niet.`,
    { label: 'bouwer (sonnet, opgeschaald)', agentType: 'bouwer', model: 'sonnet', schema: BOUW },
  )
  if (opnieuw) bouw = opnieuw
}
if (bouw.gestopt) {
  return { issue: ISSUE, status: 'gestopt door bouwer', reden: bouw.reden, openPunten: bouw.openPunten }
}

// ---------- review → verificatie → fix ----------
const reviewers = [
  { key: 'code', agentType: 'code-reviewer', model: 'sonnet' },
  { key: 'privacy', agentType: 'privacy-reviewer', model: 'opus' },
]
if (intake.raaktUI) reviewers.push({ key: 'toegankelijkheid', agentType: 'a11y-reviewer', model: 'sonnet' })

const reviewPrompt = (r, ronde, vorige, vorigeHead) => ronde === 1
  ? `${ctx}

Review ronde 1: bekijk \`git diff ${BASIS}...${BRANCH}\` en de context.
Focus op je eigen domein (${r.key}). Rapporteer alleen echte problemen.`
  : `${ctx}

Review ronde ${ronde} (hercontrole). Bekijk ALLEEN de fix-commits: \`git diff ${vorigeHead || BASIS}..${BRANCH}\`.
1. Rapporteer elk van deze eerdere bevindingen opnieuw als ze NIET (volledig) opgelost zijn:
${vorige.length ? vorige.map((b, i) => `   ${i + 1}. [${b.ernst}] ${b.bestand}:${b.regel || '?'} - ${b.beschrijving}`).join('\n') : '   (geen in jouw domein)'}
2. Rapporteer nieuwe problemen in jouw domein (${r.key}) die door de fix-commits ontstaan.
Geen nieuwe opmerkingen over code die de fix niet raakte.`

let ronde = 1
let openBlokkers = []
let vorigeHead = ''
const kleineOpmerkingen = []
const reviewLog = []

while (true) {
  phase('Review')
  // Barrière nodig: de fix-ronde heeft ALLE bevestigde bevindingen samen nodig.
  // Ronde 1: alle reviewers. Daarna alleen de domeinen met open bevindingen, plus privacy altijd.
  const actief = ronde === 1
    ? reviewers
    : reviewers.filter((r) => r.key === 'privacy' || openBlokkers.some((b) => b.domein === r.key))
  const resultaten = await parallel(
    actief.map((r) => () =>
      agent(reviewPrompt(r, ronde, openBlokkers.filter((b) => b.domein === r.key), vorigeHead), {
        label: `${r.key}-review r${ronde}`, phase: 'Review', agentType: r.agentType, model: r.model, schema: BEVINDINGEN,
      }).then((res) => ({ r, bevindingen: res ? res.bevindingen : null })),
    ),
  )

  phase('Verificatie')
  // Eén verifier per reviewer (geen agent per bevinding). Alleen blokkerend en belangrijk worden geverifieerd.
  const geverifieerd = await parallel(
    resultaten.filter(Boolean).map((x) => () => {
      if (x.bevindingen === null) {
        return Promise.resolve({ key: x.r.key, echt: [], mislukt: true })
      }
      const zwaar = x.bevindingen.filter((b) => b.ernst !== 'klein')
      x.bevindingen.filter((b) => b.ernst === 'klein').forEach((b) => kleineOpmerkingen.push({ ...b, domein: x.r.key }))
      if (!zwaar.length) return Promise.resolve({ key: x.r.key, echt: [] })
      return agent(
        `Je bent een sceptische verifier. Probeer elke bevinding hieronder te WEERLEGGEN door de code op branch ${BRANCH} te lezen (en waar nuttig tests of de build te draaien).
Een bevinding is alleen echt als het scenario werkelijk kan optreden. Geef per index een oordeel.

${zwaar.map((b, i) => `[${i}] (${b.ernst}) ${b.bestand}:${b.regel || '?'} - ${b.beschrijving}\nScenario: ${b.scenario}`).join('\n\n')}`,
        {
          label: `verifieer ${x.r.key} r${ronde}`, phase: 'Verificatie',
          model: x.r.key === 'privacy' ? 'opus' : 'sonnet', schema: OORDELEN,
        },
      ).then((v) => {
        const oordelen = v ? v.oordelen : []
        // Geen oordeel = niet weerlegd → blijft staan (liever een fix te veel dan een gemist lek).
        const echt = zwaar.filter((_, i) => {
          const o = oordelen.find((y) => y.index === i)
          return !o || o.echt
        })
        return { key: x.r.key, echt }
      })
    }),
  )

  const mislukt = geverifieerd.filter(Boolean).filter((g) => g.mislukt).map((g) => g.key)
  if (mislukt.length) log(`Let op: review mislukt voor ${mislukt.join(', ')}: telt als niet gereviewd`)
  openBlokkers = geverifieerd.filter(Boolean).flatMap((g) => g.echt.map((b) => ({ ...b, domein: g.key })))
  reviewLog.push({ ronde, bevestigd: openBlokkers.length, mislukteReviews: mislukt })
  log(`Ronde ${ronde}: ${openBlokkers.length} bevestigde bevinding(en) (blokkerend of belangrijk)`)

  if ((!openBlokkers.length && !mislukt.length) || ronde > MAX_FIXRONDES) break

  phase('Fix')
  if (!openBlokkers.length) break // alleen mislukte reviews: niet blind fixen, melden aan de mens
  // Opschalen: privacyproblemen of bevindingen op tier klein worden gefixt door bouwer-kritiek (opus).
  const escaleer = intake.tier === 'klein' || openBlokkers.some((b) => b.domein === 'privacy')
  const FIXER = escaleer ? 'bouwer-kritiek' : BOUWER
  const FIXMODEL = escaleer ? 'opus' : BOUWMODEL
  if (escaleer && FIXER !== BOUWER) log(`Fix opgeschaald naar ${FIXER} (${FIXMODEL})`)
  const fix = await agent(
    `${ctx}

De reviews vonden deze bevestigde problemen op branch ${BRANCH}. Noteer eerst \`git rev-parse HEAD\` (geef dat terug als vorigeHead). Los dan alle problemen op, draai lint en build (en tests), en commit.
Is een probleem al aanwezig op ${BASIS} en valt het buiten de scope van dit issue, los het dan NIET hier op: noem het in openPunten als voorstel voor een apart issue, en zorg alleen dat deze wijziging het niet erger maakt.
${openBlokkers.map((b, i) => `${i + 1}. [${b.domein}/${b.ernst}] ${b.bestand}:${b.regel || '?'} - ${b.beschrijving}\n   Scenario: ${b.scenario}`).join('\n')}`,
    { label: `fix r${ronde} (${FIXMODEL})`, phase: 'Fix', agentType: FIXER, model: FIXMODEL, schema: FIX },
  )
  if (fix) vorigeHead = fix.vorigeHead
  if (fix) bouw = { ...bouw, ...fix, criteriaGehaald: fix.criteriaGehaald.length ? fix.criteriaGehaald : bouw.criteriaGehaald }
  ronde++
}

// ---------- afronden ----------
phase('Afronden')
const klaar = openBlokkers.length === 0 && !reviewLog.some((r) => r.mislukteReviews.length)
const samenvatting = {
  issue: ISSUE,
  titel: intake.titel,
  tier: intake.tier,
  branch: BRANCH,
  status: klaar ? 'klaar voor menselijke review' : 'mens nodig: open bevindingen na fix-rondes',
  criteriaGehaald: bouw.criteriaGehaald,
  criteriaOpen: bouw.criteriaOpen,
  dependencies: bouw.dependencies,
  openPunten: bouw.openPunten,
  openBevindingen: openBlokkers,
  kleineOpmerkingen,
  reviewrondes: reviewLog,
}

if (MAAK_PR) {
  const pr = await agent(
    `Push branch ${BRANCH} naar origin. Bestaat er al een open pull request voor die branch, werk dan de body daarvan bij (PATCH) in plaats van een nieuwe te openen. Anders: open een DRAFT pull request naar ${BASIS} in ${REPO} via \`gh api repos/${REPO}/pulls -f draft=true ...\`.
Gebruik de headings van .github/pull_request_template.md en vul ze in met deze gegevens (JSON):
${JSON.stringify(samenvatting, null, 2)}
Zet "Closes #${ISSUE}" in de body. ${intake.tier === 'kritiek' ? 'Vermeld bovenaan: "⚠️ tier:kritiek: verplicht een menselijke review van de privacy- en securitykeuzes."' : ''}
Geef enkel de URL van de PR terug.`,
    { label: 'draft-PR', model: 'haiku' },
  )
  samenvatting.pr = pr
}

return samenvatting

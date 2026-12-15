import { describe, expect, it } from 'vitest'
import yml from '../../../.github/workflows/deploy-license-api.yml?raw'
import { parse } from 'yaml'

// Spec licentie-API §8 en §10.7, naar het voorbeeld van apps/gezinsplan/src/deployWorkflow.test.ts:
// het weghalen van de poort, de environment of de ancestor-check moet een rode test geven.

const POORT = "vars.LICENTIE_API_LIVEGANG_KLAAR == 'ja'"
const doc = parse(yml)

describe('deploy-license-api.yml', () => {
  it('deploy draait alleen op main en alleen als de poort open staat', () => {
    const cond: string = doc.jobs.deploy.if
    expect(cond).toContain("github.ref == 'refs/heads/main'")
    expect(cond).toContain(POORT)
    expect(cond).toContain('&&')
    expect(cond).not.toContain('||')
  })

  it('de poort hangt van een exacte waarde af, niet van "iets ingevuld"', () => {
    expect(yml).not.toMatch(/if:.*vars\.LICENTIE_API_LIVEGANG_KLAAR\s*(\)|$|&&)/m)
    expect(yml).not.toContain("vars.LICENTIE_API_LIVEGANG_KLAAR != ''")
  })

  it('deploy gebruikt de environment license-api-production', () => {
    expect(doc.jobs.deploy.environment).toBe('license-api-production')
  })

  it('een gesloten poort is zichtbaar in de run en raakt geen secrets', () => {
    const job = doc.jobs['poort-livegang']
    expect(job.if).toContain("vars.LICENTIE_API_LIVEGANG_KLAAR != 'ja'")
    expect(JSON.stringify(job)).toContain('::warning::')
    expect(JSON.stringify(job)).not.toContain('secrets.')
  })

  it('alleen de deploy-job heeft secrets, en alleen de deploysleutel', () => {
    const secrets = [...yml.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1])
    expect(new Set(secrets)).toEqual(new Set(['BUNNY_LICENSE_API_DEPLOY_KEY']))
    // CI krijgt nooit databasegegevens, de tekensleutel of de pepper (spec §8.2).
    // Op de geparste workflow: het commentaar mag die namen wel noemen om uit te leggen waarom niet.
    const zonderCommentaar = JSON.stringify(doc)
    for (const forbidden of ['DATABASE', 'LICENSE_SIGNING_JWK', 'LOG_PEPPER']) expect(zonderCommentaar).not.toContain(forbidden)
  })

  it('GITHUB_TOKEN: alleen lezen op workflowniveau; de deploy-job krijgt alleen wat de controles nodig hebben', () => {
    // Bewust aangepast in #96: de environmentcheck leest de environment (actions: read),
    expect(doc.permissions).toEqual({ contents: 'read' })
    // en maakt een eigen deployment-record voor de rollbackcontrole (deployments: write).
    expect(doc.jobs.deploy.permissions).toEqual({ contents: 'read', actions: 'read', deployments: 'write' })
    expect(doc.jobs['poort-livegang'].permissions).toBeUndefined()
  })

  it('de environmentcheck staat direct na de checkout, vóór elke stap die een secret ziet (#96)', () => {
    const steps = doc.jobs.deploy.steps as { id?: string; name: string; run?: string; env?: Record<string, string> }[]
    const check = steps.findIndex((s) => s.id === 'environment')
    expect(check).toBe(1)
    const eersteSecret = steps.findIndex((s) => JSON.stringify(s).includes('secrets.'))
    expect(eersteSecret).toBeGreaterThan(check)
    const stap = steps[check]
    expect(JSON.stringify(stap)).not.toContain('secrets.')
    expect(stap.env?.GH_TOKEN).toBe('${{ github.token }}')
    expect(stap.run).toMatch(/set -euo pipefail/)
    expect(stap.run).toContain('environments/license-api-production"')
    expect(stap.run).toContain('environments/license-api-production/deployment-branch-policies"')
    expect(stap.run).toContain('node services/license-api/scripts/controleer-environment.mjs')
    // Geen `if:` en geen continue-on-error: de controle kan niet overgeslagen worden.
    expect((stap as Record<string, unknown>).if).toBeUndefined()
    expect((stap as Record<string, unknown>)['continue-on-error']).toBeUndefined()
  })

  it('rollback: de invoer commit gaat via env naar kies-commit.sh met de ancestor-check, nooit rechtstreeks in een script', () => {
    expect(doc.on.workflow_dispatch.inputs.commit.type).toBe('string')
    const steps = doc.jobs.deploy.steps as { id?: string; run?: string; env?: Record<string, string> }[]
    const doel = steps.find((s) => s.id === 'doel')!
    expect(doel.env?.INVOER).toBe('${{ inputs.commit }}')
    expect(doel.run).toContain('kies-commit.sh "${INVOER:-}" origin/main')
    for (const s of steps) if (s.run) expect(s.run).not.toMatch(/\$\{\{\s*(inputs|github\.event)\./)
  })

  it('checkout zonder bewaarde credentials en met volledige geschiedenis (nodig voor de ancestor-check)', () => {
    const checkout = doc.jobs.deploy.steps[0]
    expect(checkout.with['persist-credentials']).toBe(false)
    expect(checkout.with['fetch-depth']).toBe(0)
  })

  it('volgorde: controles en bundelcheck vóór de upload, smoketest erna, automatische rollback bij een fout', () => {
    const names = (doc.jobs.deploy.steps as { name: string }[]).map((s) => s.name)
    const at = (n: string) => names.findIndex((x) => x.startsWith(n))
    for (const n of ['Audit', 'Lint', 'Tests', 'Privacy-guard', 'Bundel bouwen', 'Bundel controleren', 'Huidige live code bewaren']) {
      expect(at(n), n).toBeGreaterThan(-1)
      expect(at(n), n).toBeLessThan(at('Upload naar het Edge Script'))
    }
    expect(at('Smoketest')).toBeGreaterThan(at('Upload naar het Edge Script'))
    const rollback = doc.jobs.deploy.steps[at('Automatische rollback')]
    expect(rollback.if).toBe("failure() && steps.upload.outcome == 'success'")
    expect(rollback.run).toContain('vorige.mjs')
    expect(rollback.run).toMatch(/exit 1\s*$/)
  })

  it('een rollback is alleen een strikte voorouder van main, nooit de huidige main', () => {
    // Review #18: anders maakt de SHA van main invullen de blokkerende audit facultatief.
    const steps = doc.jobs.deploy.steps as { id?: string; run?: string }[]
    const run = steps.find((s) => s.id === 'doel')!.run!
    expect(run).toContain('git rev-parse --verify origin/main')
    expect(run).toMatch(/"\$sha" == "\$main_sha"/)
    expect(run).toMatch(/rollback=ja/)
  })

  describe('rollback alleen naar een eerder geslaagde deploy (#96)', () => {
    type Step = { id?: string; name: string; if?: string; run?: string; env?: Record<string, string> }
    const steps = doc.jobs.deploy.steps as Step[]
    const idx = (pred: (s: Step) => boolean) => steps.findIndex(pred)

    it('het deployment-record draagt de echt gedeployde commit (steps.doel.outputs.sha) in de payload, met ref main', () => {
      const i = idx((s) => s.id === 'record')
      expect(i).toBeGreaterThan(idx((s) => s.id === 'doel'))
      const stap = steps[i]
      expect(stap.env?.DOEL_SHA).toBe('${{ steps.doel.outputs.sha }}')
      expect(JSON.stringify(stap)).not.toContain('github.sha')
      expect(stap.run).toContain('repos/$REPO/deployments"')
      expect(stap.run).toContain('task: "license-api-upload"')
      expect(stap.run).toContain('environment: "license-api-production"')
      expect(stap.run).toContain('auto_merge: false')
      expect(stap.run).toContain('required_contexts: []')
      // Review van #96: ref = een SHA valt niet onder de branchregel `main` van de environment
      // (kans op een 422 die elke deploy blokkeert). Daarom ref main, en de commit in de payload.
      expect(stap.run).toContain('ref: "main"')
      expect(stap.run).not.toContain('--arg ref')
      expect(stap.run).toContain('--arg commit "$DOEL_SHA"')
      expect(stap.run).toContain('payload: {commit: $commit}')
      // Een mislukt record stopt de deploy met een uitleg (README, "Deployment-records").
      expect(stap.run).toContain('::error::')
      // Vóór de upload: een deploy zonder record kan later geen rollbackdoel worden.
      expect(i).toBeLessThan(idx((s) => s.id === 'upload'))
    })

    it('status success pas na de smoketest en na de automatische rollback; failure bij elke fout', () => {
      const success = idx((s) => s.id === 'record-geslaagd')
      expect(success).toBeGreaterThan(idx((s) => s.id === 'smoketest'))
      expect(success).toBeGreaterThan(idx((s) => s.name.startsWith('Automatische rollback')))
      expect(steps[success].if).toBeUndefined()
      expect(steps[success].run).toContain('state=success')
      expect(steps[success].env?.RECORD_ID).toBe('${{ steps.record.outputs.id }}')
      const failure = idx((s) => s.id === 'record-mislukt')
      expect(failure).toBe(steps.length - 1)
      expect(steps[failure].if).toBe("(failure() || cancelled()) && steps.record.outputs.id != ''")
      expect(steps[failure].run).toContain('state=failure')
      for (const s of [steps[success], steps[failure]]) expect(JSON.stringify(s)).not.toContain('secrets.')
    })

    it('de rollbackcontrole staat vóór de audit en vóór elke secret, en alleen bij een rollback', () => {
      const i = idx((s) => s.id === 'rollback-doel')
      expect(i).toBeGreaterThan(idx((s) => s.id === 'doel'))
      expect(i).toBeLessThan(idx((s) => s.run?.includes('npm audit') ?? false))
      expect(i).toBeLessThan(idx((s) => JSON.stringify(s).includes('secrets.')))
      expect(i).toBeLessThan(idx((s) => s.id === 'record'))
      const stap = steps[i]
      expect(stap.if).toBe("steps.doel.outputs.rollback == 'ja'")
      expect(stap.env?.DOEL_SHA).toBe('${{ steps.doel.outputs.sha }}')
      expect(stap.run).toMatch(/set -euo pipefail/)
      expect(stap.run).toContain('task=license-api-upload')
      // Geen filter op sha (dat is de HEAD van main bij het aanmaken), wel alle pagina's: het
      // script zoekt de commit in payload.commit.
      expect(stap.run).not.toContain('sha=$DOEL_SHA')
      expect(stap.run).toContain('--paginate')
      // Het script komt uit de workflow-commit (main), niet uit de oudere gekozen commit.
      expect(stap.run).toContain('$RUNNER_TEMP/deploy/controleer-rollback-doel.mjs" controleer')
      expect(steps.find((s) => s.id === 'doel')!.run).toContain('cp services/license-api/scripts/controleer-rollback-doel.mjs "$RUNNER_TEMP/deploy/"')
    })
  })

  describe('record-test: de deployment-API zonder deploy nagaan (review van #96)', () => {
    type Step = { id?: string; name: string; if?: string; run?: string; env?: Record<string, string> }
    const job = doc.jobs['record-test']

    it('alleen manueel op main, en nooit samen met een deploy of de poortmelding', () => {
      expect(doc.on.workflow_dispatch.inputs.recordtest.type).toBe('boolean')
      expect(doc.on.workflow_dispatch.inputs.recordtest.default).toBe(false)
      expect(job.if).toBe("github.ref == 'refs/heads/main' && github.event_name == 'workflow_dispatch' && inputs.recordtest == true")
      expect(doc.jobs.deploy.if).toContain('inputs.recordtest != true')
      expect(doc.jobs['poort-livegang'].if).toContain('inputs.recordtest != true')
    })

    it('geen environment, geen secrets, alleen de rechten voor deployment-records', () => {
      expect(job.environment).toBeUndefined()
      expect(JSON.stringify(job)).not.toContain('secrets.')
      expect(job.permissions).toEqual({ contents: 'read', deployments: 'write' })
    })

    it('maakt het record exact zoals de deploy, met een eigen task, en ruimt het op', () => {
      const steps = job.steps as Step[]
      const run = steps.map((s) => s.run ?? '').join('\n')
      expect(run).toContain('ref: "main"')
      expect(run).toContain('environment: "license-api-production"')
      expect(run).toContain('payload: {commit: $commit}')
      expect(run).toContain('task: "license-api-recordtest"')
      expect(run).not.toContain('task: "license-api-upload"')
      // Leest het terug langs dezelfde weg als de rollbackcontrole.
      expect(run).toContain('controleer-rollback-doel.mjs controleer')
      expect(run).toContain('license-api-recordtest')
      expect(run).toContain('state=inactive')
      expect(run).toContain('--method DELETE')
    })
  })

  it('audit: een gewone deploy blokkeert volledig, een rollback blokkeert op productie en op malware', () => {
    const steps = doc.jobs.deploy.steps as { id?: string; name: string; if?: string; run?: string }[]
    const audits = steps.filter((s) => s.run?.includes('npm audit'))
    expect(audits).toHaveLength(2)
    const gewoon = audits.find((s) => s.name === 'Audit')!
    expect(gewoon.if).toBe("steps.doel.outputs.rollback != 'ja'")
    expect(gewoon.run).toContain('npm audit --package-lock-only --omit=dev --audit-level=high')
    expect(gewoon.run).toContain('npm audit --package-lock-only --audit-level=critical')

    const rollback = audits.find((s) => s.name !== 'Audit')!
    expect(rollback.if).toBe("steps.doel.outputs.rollback == 'ja'")
    // Productie-dependencies draaien in het Edge Script naast de secrets: die blokkeren altijd.
    expect(rollback.run).toMatch(/set -euo pipefail/)
    expect(rollback.run).toMatch(/^npm audit --package-lock-only --omit=dev --audit-level=high$/m)
    // Malware blokkeert ook op een dev-dependency: die draait in de build en kan de bundel vergiftigen.
    expect(rollback.run).toContain('audit-rollback.mjs')
    expect(rollback.run).toContain('$RUNNER_TEMP/deploy/audit-rollback.mjs')
    // Alleen een gewone critical op een dev-dependency is bij een rollback een waarschuwing.
    expect(rollback.run).toMatch(/if ! npm audit --package-lock-only --audit-level=critical; then[\s\S]*::warning::/)
    // Het controlescript komt uit de workflow-commit (main), niet uit de oudere gekozen commit.
    expect(steps.find((s) => s.id === 'doel')!.run).toContain('cp services/license-api/scripts/audit-rollback.mjs "$RUNNER_TEMP/deploy/"')
  })

  it('audit vóór de installatie, en installeren zonder install-scripts (review #18)', () => {
    const steps = doc.jobs.deploy.steps as { name: string; run?: string }[]
    const eersteAudit = steps.findIndex((s) => s.run?.includes('npm audit'))
    const installatie = steps.findIndex((s) => s.run?.includes('npm ci'))
    expect(eersteAudit).toBeGreaterThan(-1)
    expect(installatie).toBeGreaterThan(eersteAudit)
    for (const s of steps.filter((x) => x.run?.includes('npm audit'))) expect(s.run).not.toMatch(/npm audit --(?!package-lock-only)/)
    expect(steps[installatie].run).toContain('npm ci --ignore-scripts')
  })

  it('de poort noemt de volledige toets van ADR-0010 (E1 tot E5, Q-03 vraag 1 tot 5)', () => {
    // De API verwerkt licentiegegevens: een gedeeltelijke toets (alleen vraag 1, 3 en 4) volstaat niet.
    expect(yml).not.toMatch(/vraag 1, 3 en 4/)
    expect(yml).toMatch(/E1 tot (en met )?E5/)
    const warning = JSON.stringify(doc.jobs['poort-livegang'])
    expect(warning).toContain('vraag 1 tot 5')
    expect(warning).toContain('E1 tot E5')
  })

  it('alle acties staan op een volledige commit-SHA', () => {
    const uses = [...yml.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1])
    expect(uses.length).toBeGreaterThan(0)
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/)
  })

  it('nooit twee deploys tegelijk', () => {
    expect(doc.concurrency).toEqual({ group: 'deploy-license-api', 'cancel-in-progress': false })
  })
})

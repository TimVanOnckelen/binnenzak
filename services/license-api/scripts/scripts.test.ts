import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseJwks } from '@binnenzak/license'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { smoketest } from './smoketest.mjs'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { main, maakSleutel } from './sleutel-maken.mjs'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { controleerBundel } from './controleer-bundel.mjs'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { malwareAdvisories } from './audit-rollback.mjs'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { controleerEnvironment } from './controleer-environment.mjs'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { controleerRollbackDoel, kandidaatIds } from './controleer-rollback-doel.mjs'
import { createSigner } from '../src/sign'
import { createSigningKey, createTestEnv } from '../src/testkit'

// Spec licentie-API §7.3 (sleutel maken) en §8.3 (smoketest na de deploy).

const BASE = 'https://api.binnenzak.be'

function fetchVia(env: Awaited<ReturnType<typeof createTestEnv>>) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => env.app.handle(new Request(String(input), init), { clientIp: null })) as typeof fetch
}

describe('smoketest.mjs', () => {
  it('slaagt tegen een correct geconfigureerde API', async () => {
    const env = await createTestEnv()
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: env.signing.jwksText })).toEqual([])
  })

  it('faalt als de live JWKS verschilt van packages/license/jwks.json', async () => {
    const env = await createTestEnv()
    const other = await createSigningKey('ander')
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: other.jwksText })).toContain('1 jwks byte voor byte')
  })

  it('faalt als de tekensleutel niet in de JWKS staat (POST /v1/token geeft 503)', async () => {
    const signing = await createSigningKey('a')
    const other = await createSigningKey('b')
    const env = await createTestEnv({ signing, jwksText: other.jwksText })
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: other.jwksText })).toContain('2 token zonder Authorization geeft 401')
  })

  it('faalt als de API extra velden of een vreemde origin zou aanvaarden', async () => {
    const env = await createTestEnv()
    const loose = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await fetchVia(env)(input, init)
      if (init?.method === 'POST' && init.body) return new Response('{"token":"a.b.c"}', { status: 200, headers: { 'Cache-Control': 'no-store' } })
      if (init?.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*' } })
      return res
    }) as typeof fetch
    const fouten = await smoketest({ baseUrl: BASE, fetchFn: loose, jwksText: env.signing.jwksText })
    expect(fouten).toContain('3 body met extra veld geeft 400')
    expect(fouten).toContain('4 preflight vreemde origin geeft 403')
  })

  it('slaagt ook met een ingestelde dienstsleutel (401 zonder sleutel)', async () => {
    const env = await createTestEnv({ env: { MELDINGEN_DIENSTSLEUTEL: 'B'.repeat(42) + 'A' } })
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: env.signing.jwksText })).toEqual([])
  })

  it('faalt als het interne endpoint zonder sleutel of met een Origin iets zou geven', async () => {
    const env = await createTestEnv()
    const open = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/v1/intern/staffels')) return new Response('{}', { status: 200, headers: { 'Cache-Control': 'no-store' } })
      return fetchVia(env)(input, init)
    }) as typeof fetch
    const fouten = await smoketest({ baseUrl: BASE, fetchFn: open, jwksText: env.signing.jwksText })
    expect(fouten).toContain('6 intern zonder sleutel geeft 401 of 503')
    expect(fouten).toContain('6 intern met Origin geeft 403')
  })

  it('weigert een URL die geen https-origin is', async () => {
    for (const baseUrl of ['http://api.binnenzak.be', 'https://api.binnenzak.be/pad', 'geen-url']) {
      await expect(smoketest({ baseUrl, fetchFn: fetch, jwksText: '' })).rejects.toThrow()
    }
  })
})

describe('sleutel-maken.mjs', () => {
  it('maakt een publieke JWK die parseJwks aanvaardt, en een privé-JWK waarmee de API kan tekenen', async () => {
    const { publicJwk, privateJwk } = await maakSleutel('bz-2027-01')
    const jwksText = JSON.stringify({ keys: [publicJwk] })
    expect(parseJwks(JSON.parse(jwksText)).keys[0].kid).toBe('bz-2027-01')
    expect(publicJwk).not.toHaveProperty('d')
    const signer = await createSigner(JSON.stringify(privateJwk), jwksText)
    expect(signer.kid).toBe('bz-2027-01')
  })

  it('weigert een ongeldige kid', async () => {
    for (const kid of ['', 'met spatie', '../x', 'a'.repeat(65)]) await expect(maakSleutel(kid)).rejects.toThrow()
  })

  it('schrijft de privé-JWK met rechten 0600, nooit naar stdout, en overschrijft geen bestaand bestand', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sleutel-'))
    const pad = join(dir, 'prive.jwk')
    let stdout = ''
    const out = { write: (s: string) => (stdout += s) }
    expect(await main(['bz-2027-02', pad], out)).toBe(0)
    expect(statSync(pad).mode & 0o777).toBe(0o600)
    const priv = JSON.parse(readFileSync(pad, 'utf8'))
    expect(stdout).not.toContain(priv.d)
    expect(JSON.parse(stdout)).toEqual({ kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, kid: 'bz-2027-02', use: 'sig', alg: 'ES256' })

    writeFileSync(join(dir, 'bestaat'), 'oud')
    await expect(main(['bz-2027-03', join(dir, 'bestaat')], out)).rejects.toThrow()
    expect(readFileSync(join(dir, 'bestaat'), 'utf8')).toBe('oud')
  })
})

describe('kies-commit.sh (rollback alleen naar een voorouder van main)', () => {
  const script = new URL('./kies-commit.sh', import.meta.url).pathname

  function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'kies-commit-'))
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim()
    git('init', '-q', '-b', 'main')
    git('config', 'user.email', 'ci@voorbeeld.test')
    git('config', 'user.name', 'ci')
    git('config', 'commit.gpgsign', 'false')
    git('commit', '-q', '--allow-empty', '-m', 'een')
    const oud = git('rev-parse', 'HEAD')
    git('commit', '-q', '--allow-empty', '-m', 'twee')
    const main = git('rev-parse', 'HEAD')
    git('checkout', '-q', '-b', 'zijtak', oud)
    git('commit', '-q', '--allow-empty', '-m', 'niet op main')
    const zijtak = git('rev-parse', 'HEAD')
    git('checkout', '-q', 'main')
    const run = (invoer: string) => {
      try {
        return { code: 0, out: execFileSync('bash', [script, invoer, 'main', main], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
      } catch (e) {
        return { code: (e as { status: number }).status, out: '' }
      }
    }
    return { oud, main, zijtak, run }
  }

  it('lege invoer: de huidige commit', () => {
    const r = repo()
    expect(r.run('')).toEqual({ code: 0, out: r.main })
  })

  it('een voorouder van main: die commit', () => {
    const r = repo()
    expect(r.run(r.oud)).toEqual({ code: 0, out: r.oud })
  })

  it('de huidige main zelf is geen rollback: stopt (anders omzeilt de invoer de blokkerende audit)', () => {
    // Review #18: `git merge-base --is-ancestor X X` slaagt, dus zonder deze regel deployt wie de
    // SHA van main invult de nieuwste code met alleen een waarschuwing van de audit.
    const r = repo()
    expect(r.run(r.main).code).toBe(1)
  })

  it('een commit die geen voorouder van main is: stopt', () => {
    const r = repo()
    expect(r.run(r.zijtak).code).toBe(1)
  })

  it.each(['main', 'zijtak', 'HEAD~1', 'abc123', '$(touch /tmp/pwned)', '; echo x'])('invoer %j die geen volledige SHA is: stopt', (invoer) => {
    const r = repo()
    expect(r.run(invoer).code).toBe(1)
  })

  it('een volledige SHA in hoofdletters of een onbestaande SHA: stopt', () => {
    const r = repo()
    expect(r.run(r.oud.toUpperCase()).code).toBe(1)
    expect(r.run('0'.repeat(40)).code).toBe(1)
  })
})

describe('audit-rollback.mjs (malware blokkeert ook een rollback)', () => {
  const advisory = (title: string, severity = 'critical') => ({ source: 1, name: 'x', title, url: 'https://github.com/advisories/GHSA-xxxx', severity, range: '*' })
  const rapport = (vulns: Record<string, unknown>) => ({ auditReportVersion: 2, vulnerabilities: vulns, metadata: {} })

  it('vindt een malware-advisory, ook op een dev-dependency en ongeacht de ernst', () => {
    const r = rapport({
      'boos-pakket': { name: 'boos-pakket', severity: 'critical', via: [advisory('Malware in boos-pakket')] },
      'ander-pakket': { name: 'ander-pakket', severity: 'low', via: [advisory('Embedded malicious code in ander-pakket', 'low')] },
    })
    expect(malwareAdvisories(r)).toEqual(['boos-pakket: Malware in boos-pakket', 'ander-pakket: Embedded malicious code in ander-pakket'])
  })

  it('een gewone kwetsbaarheid of een verwijzing naar een ander pakket is geen malware', () => {
    const r = rapport({
      a: { name: 'a', severity: 'critical', via: [advisory('Prototype pollution in a')] },
      b: { name: 'b', severity: 'critical', via: ['a'] },
    })
    expect(malwareAdvisories(r)).toEqual([])
  })

  it('een onleesbaar rapport telt als vondst: niet vastgesteld is niet veilig', () => {
    expect(() => malwareAdvisories(null)).toThrow()
    expect(() => malwareAdvisories({ error: { code: 'ENOAUDIT' } })).toThrow()
    expect(() => malwareAdvisories(rapport({ a: { via: 'geen lijst' } }))).toThrow()
  })
})

describe('controleer-bundel.mjs', () => {
  it('aanvaardt alleen de twee toegelaten domeinen', () => {
    expect(controleerBundel('const a = "https://api.binnenzak.be"; fetch("https://login.microsoftonline.com/common/x")')).toEqual([])
    expect(controleerBundel('fetch("https://telemetrie.example.com/x")')).toEqual(['domein telemetrie.example.com'])
    expect(controleerBundel('import x from "https://esm.sh/@bunny.net/edgescript-sdk"')).toEqual(['domein esm.sh'])
  })

  it('weigert eval, new Function en node-imports', () => {
    expect(controleerBundel('eval("1")')).toEqual(['eval of new Function'])
    expect(controleerBundel('new Function("return 1")')).toEqual(['eval of new Function'])
    expect(controleerBundel('import { DatabaseSync } from "node:sqlite"')).toEqual(['node-import of require'])
  })
})

// #96: de deploysleutel is een environment-secret, en de environment moet beperkt zijn tot main.
// Dit is een tripwire tegen een verkeerde instelling, geen grens (zie het script).
describe('controleer-environment.mjs', () => {
  const env = (policy: unknown) => ({ id: 1, name: 'license-api-production', deployment_branch_policy: policy })
  const geldigBeleid = { protected_branches: false, custom_branch_policies: true }
  const lijst = (...items: unknown[]) => ({ total_count: items.length, branch_policies: items })
  const main = { id: 7, node_id: 'x', name: 'main', type: 'branch' }

  it('geldig: alleen de branch main', () => {
    expect(controleerEnvironment(env(geldigBeleid), lijst(main))).toEqual([])
  })

  it('geen beleid (elke branch mag deployen): faalt', () => {
    expect(controleerEnvironment(env(null), lijst())).not.toEqual([])
    expect(controleerEnvironment({ name: 'license-api-production' }, lijst(main))).not.toEqual([])
  })

  it('protected_branches (elke beschermde branch, niet alleen main): faalt', () => {
    expect(controleerEnvironment(env({ protected_branches: true, custom_branch_policies: false }), lijst())).not.toEqual([])
    expect(controleerEnvironment(env({ protected_branches: true, custom_branch_policies: true }), lijst(main))).not.toEqual([])
  })

  it('main plus een extra branch: faalt', () => {
    expect(controleerEnvironment(env(geldigBeleid), lijst(main, { ...main, id: 8, name: 'release' }))).not.toEqual([])
  })

  it.each(['*', 'main*', 'ma?n', 'Main', 'refs/heads/main', 'main '])('een patroon of andere naam %j: faalt', (name) => {
    expect(controleerEnvironment(env(geldigBeleid), lijst({ ...main, name }))).not.toEqual([])
  })

  it('type tag (een tag main, geen branch): faalt', () => {
    expect(controleerEnvironment(env(geldigBeleid), lijst({ ...main, type: 'tag' }))).not.toEqual([])
    expect(controleerEnvironment(env(geldigBeleid), lijst({ id: 7, name: 'main' }))).not.toEqual([])
  })

  it('een lijst die niet volledig is (paginering) of niet klopt met total_count: faalt', () => {
    expect(controleerEnvironment(env(geldigBeleid), { total_count: 2, branch_policies: [main] })).not.toEqual([])
    expect(controleerEnvironment(env(geldigBeleid), { branch_policies: [main] })).not.toEqual([])
  })

  it('een onleesbare respons faalt, en gooit niet', () => {
    for (const [e, p] of [
      [null, lijst(main)],
      [env(geldigBeleid), null],
      [env('x'), lijst(main)],
      [env({ protected_branches: 'false', custom_branch_policies: 'true' }), lijst(main)],
      [env(geldigBeleid), { total_count: 1, branch_policies: 'main' }],
      [env(geldigBeleid), { total_count: 1, branch_policies: [null] }],
      [[], []],
    ]) {
      expect(controleerEnvironment(e, p)).not.toEqual([])
    }
  })

  it('de foutmeldingen bevatten geen invoer van de API (geen echo)', () => {
    const fouten: string[] = controleerEnvironment(env(geldigBeleid), lijst({ ...main, name: '<script>boos</script>' }))
    expect(fouten.length).toBeGreaterThan(0)
    for (const f of fouten) expect(f).not.toContain('boos')
  })
})

// #96: een rollback mag alleen naar een commit die ooit geslaagd gedeployd werd, volgens de
// deployment-records die de workflow zelf maakt (task license-api-upload, ref main, de echt
// gedeployde commit in payload.commit). Ref main en niet de SHA: de environment is beperkt tot de
// branch main, en een SHA als ref valt daar niet onder (review van #96).
describe('controleer-rollback-doel.mjs', () => {
  const SHA = 'a'.repeat(40)
  const ANDER = 'b'.repeat(40)
  // `sha` is de HEAD van main bij het aanmaken; bij een rollback is dat bewust NIET de commit.
  const record = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    sha: ANDER,
    ref: 'main',
    task: 'license-api-upload',
    environment: 'license-api-production',
    payload: { commit: SHA },
    ...over,
  })
  const status = (state: string, id = 1) => ({ id, state, environment: 'license-api-production' })

  it('geen records: geen rollback', () => {
    expect(kandidaatIds([], SHA)).toEqual([])
    expect(controleerRollbackDoel(SHA, [], {})).not.toEqual([])
  })

  it('alleen failure (of nog geen status): geen rollback', () => {
    expect(controleerRollbackDoel(SHA, [record(1)], { 1: [status('failure')] })).not.toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1)], { 1: [] })).not.toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1), record(2)], { 1: [status('error')], 2: [status('in_progress')] })).not.toEqual([])
  })

  it('success, ook na een eerdere failure of gevolgd door inactive (een nieuwere deploy): rollback mag', () => {
    expect(controleerRollbackDoel(SHA, [record(1)], { 1: [status('success')] })).toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1), record(2)], { 1: [status('failure')], 2: [status('success', 2), status('failure', 1)] })).toEqual([])
    // GitHub zet een oudere geslaagde deploy op inactive zodra een nieuwere slaagt.
    expect(controleerRollbackDoel(SHA, [record(1)], { 1: [status('inactive', 2), status('success', 1)] })).toEqual([])
  })

  it('een record met een andere task (bv. de automatische deployment van de job): telt niet', () => {
    expect(kandidaatIds([record(1, { task: 'deploy' })], SHA)).toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1, { task: 'deploy' })], { 1: [status('success')] })).not.toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1, { environment: 'github-pages' })], { 1: [status('success')] })).not.toEqual([])
    // Een testrecord (record-test-job) telt nooit als rollbackdoel.
    expect(kandidaatIds([record(1, { task: 'license-api-recordtest' })], SHA)).toEqual([])
  })

  it('de commit komt uit payload.commit, niet uit sha of ref', () => {
    // sha = de gekozen commit maar payload wijst elders heen: telt niet.
    expect(kandidaatIds([record(1, { sha: SHA, payload: { commit: ANDER } }), record(2)], SHA)).toEqual([2])
    expect(controleerRollbackDoel(SHA, [record(1, { sha: SHA, payload: { commit: ANDER } })], { 1: [status('success')] })).not.toEqual([])
    // Het oude formaat (ref = de SHA, geen payload) telt niet: zo'n record werd nooit aangemaakt.
    expect(kandidaatIds([record(1, { sha: SHA, ref: SHA, payload: {} })], SHA)).toEqual([])
    // Alleen ref main.
    expect(kandidaatIds([record(1, { ref: 'feature' })], SHA)).toEqual([])
    // GitHub geeft de payload soms als JSON-string terug; die wordt veilig gelezen.
    expect(kandidaatIds([record(1, { payload: JSON.stringify({ commit: SHA }) })], SHA)).toEqual([1])
    expect(kandidaatIds([record(1, { payload: '{kapot' }), record(2, { payload: null }), record(3, { payload: { commit: [SHA] } })], SHA)).toEqual([])
    // Een geërfde eigenschap telt niet.
    expect(kandidaatIds([record(1, { payload: Object.create({ commit: SHA }) })], SHA)).toEqual([])
  })

  it('onbetrouwbare invoer faalt, gooit niet bij de controle, en geeft alleen geldige ID\'s door aan de shell', () => {
    expect(() => kandidaatIds(null, SHA)).toThrow()
    expect(() => kandidaatIds({ deployments: [] }, SHA)).toThrow()
    expect(() => kandidaatIds([], 'main')).toThrow()
    // Alleen de twee gekende tasks.
    expect(() => kandidaatIds([], SHA, 'deploy')).toThrow()
    expect(kandidaatIds([record(1, { task: 'license-api-recordtest' })], SHA, 'license-api-recordtest')).toEqual([1])
    // Een ID die geen positief geheel getal is, wordt nooit doorgegeven (komt in een gh api-pad).
    expect(kandidaatIds([record(1, { id: '1; rm -rf /' }), record(2, { id: -3 }), record(3, { id: 1.5 }), null, record(4)], SHA)).toEqual([4])
    expect(controleerRollbackDoel(SHA, null, {})).not.toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1)], { 1: 'success' })).not.toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1)], { 1: [null, { state: ['success'] }] })).not.toEqual([])
    expect(controleerRollbackDoel(SHA, [record(1)], null)).not.toEqual([])
    expect(controleerRollbackDoel('main', [record(1)], { 1: [status('success')] })).not.toEqual([])
  })
})


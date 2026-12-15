import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

// scripts/bunny-upload.sh (#110, spec website §4.6 en §10). Het script krijgt het wachtwoord van
// de Storage Zone. Deze test draait het met een nep-curl die alleen noteert wat hij zou doen:
// zo is na te gaan dat het wachtwoord nooit naar een andere host of op de opdrachtregel gaat,
// en dat index.html als laatste komt.

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', 'bunny-upload.sh')
const GEHEIM = 'geheim-wachtwoord-123'

let mappen: string[] = []
afterEach(() => {
  for (const m of mappen) rmSync(m, { recursive: true, force: true })
  mappen = []
})

function opzet(bestanden: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-upload-'))
  mappen.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const log = join(root, 'curl.log')
  // Nep-curl: schrijft de argumenten (één per regel) en stdin naar het log.
  writeFileSync(join(bin, 'curl'), `#!/usr/bin/env bash\n{ echo "ARGS"; printf '%s\\n' "$@"; echo "STDIN"; cat; } >> "${log}"\n`)
  chmodSync(join(bin, 'curl'), 0o755)
  const dist = join(root, 'dist')
  for (const [rel, inhoud] of Object.entries(bestanden)) {
    mkdirSync(dirname(join(dist, rel)), { recursive: true })
    writeFileSync(join(dist, rel), inhoud)
  }
  return { root, bin, log, dist }
}

function draai(o: ReturnType<typeof opzet>, env: Record<string, string>) {
  try {
    const stdout = execFileSync('bash', [SCRIPT, o.dist], {
      env: { PATH: `${o.bin}:${process.env.PATH}`, BUNNY_STORAGE_HOST: 'storage.bunnycdn.com', BUNNY_STORAGE_ZONE: 'binnenzak-site', BUNNY_STORAGE_PASSWORD: GEHEIM, ...env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, uit: stdout }
  } catch (e) {
    const fout = e as { status: number; stdout: string; stderr: string }
    return { code: fout.status, uit: `${fout.stdout}${fout.stderr}` }
  }
}

const SITE = { 'index.html': 'i', 'privacy.html': 'p', 'assets/site-abc.css': 'c', 'assets/a.woff2': 'f', 'favicon.svg': 's' }

describe('scripts/bunny-upload.sh', () => {
  it('uploadt eerst de assets, dan de pagina’s, index.html als laatste', () => {
    const o = opzet(SITE)
    const r = draai(o, {})
    expect(r.code).toBe(0)
    const urls = readFileSync(o.log, 'utf8').split('\n').filter((l) => l.startsWith('https://'))
    expect(urls).toEqual([
      'https://storage.bunnycdn.com/binnenzak-site/assets/a.woff2',
      'https://storage.bunnycdn.com/binnenzak-site/assets/site-abc.css',
      'https://storage.bunnycdn.com/binnenzak-site/favicon.svg',
      'https://storage.bunnycdn.com/binnenzak-site/privacy.html',
      'https://storage.bunnycdn.com/binnenzak-site/index.html',
    ])
  })

  it('geeft het wachtwoord alleen via stdin, nooit als argument, en nooit in de uitvoer', () => {
    const o = opzet(SITE)
    const r = draai(o, {})
    const log = readFileSync(o.log, 'utf8')
    for (const blok of log.split('ARGS\n').filter(Boolean)) {
      const [args, stdin] = blok.split('STDIN\n')
      expect(args).not.toContain(GEHEIM)
      expect(stdin).toContain(`AccessKey: ${GEHEIM}`)
      expect(args).toContain("--proto\n=https\n")
      expect(args).toMatch(/Checksum: [0-9A-F]{64}/)
    }
    expect(r.uit).not.toContain(GEHEIM)
  })

  it.each([
    ['een host die niet van Bunny is', { BUNNY_STORAGE_HOST: 'storage.bunnycdn.com.evil.example' }],
    ['een lege host', { BUNNY_STORAGE_HOST: '' }],
    ['een ongeldige zone', { BUNNY_STORAGE_ZONE: 'zone/../andere' }],
    ['een wachtwoord met een regeleinde', { BUNNY_STORAGE_PASSWORD: 'a\nheader = "x"' }],
    ['geen wachtwoord', { BUNNY_STORAGE_PASSWORD: '' }],
  ])('weigert %s zonder iets te versturen', (_naam, env) => {
    const o = opzet(SITE)
    const r = draai(o, env)
    expect(r.code).not.toBe(0)
    expect(() => readFileSync(o.log, 'utf8')).toThrow()
  })

  it('stopt bij een onverwachte bestandsnaam vóór er iets vertrekt', () => {
    const o = opzet({ ...SITE, 'assets/a b.css': 'x' })
    const r = draai(o, {})
    expect(r.code).not.toBe(0)
    expect(() => readFileSync(o.log, 'utf8')).toThrow()
  })

  it('weigert een map zonder index.html', () => {
    const o = opzet({ 'privacy.html': 'p' })
    expect(draai(o, {}).code).not.toBe(0)
  })
})

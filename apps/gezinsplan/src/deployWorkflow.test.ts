import { describe, expect, it } from 'vitest'
import deployYml from '../../../.github/workflows/deploy.yml?raw'
import bunnyMd from '../../../docs/hosting/bunny.md?raw'

// Bewaakt #2, ADR-0010 (E3) en docs/hosting/bunny.md §0: de upload naar de Storage Zone zet de
// app meteen publiek op https://binnenzak.b-cdn.net. Zolang de logging van de Pull Zone niet
// aantoonbaar uit staat, mag er dus niets geüpload worden, ook niet bij een merge op main.
// Een tekstcontrole volstaat: we willen dat het weghalen van de poort een rode test geeft.

const POORT = "vars.BUNNY_LIVEGANG_KLAAR == 'ja'"

function jobBlok(job: string): string {
  const start = deployYml.indexOf(`\n  ${job}:\n`)
  expect(start, `job ${job} bestaat`).toBeGreaterThan(-1)
  const rest = deployYml.slice(start + 1)
  const volgende = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return volgende === -1 ? rest : rest.slice(0, volgende + 1)
}

function ifRegel(job: string): string {
  const regel = jobBlok(job)
    .split('\n')
    .find((r) => /^ {4}if:/.test(r))
  expect(regel, `job ${job} heeft een if`).toBeDefined()
  return regel as string
}

describe('deploy.yml: poort voor de livegang', () => {
  it('build-and-deploy draait alleen op main en alleen als de poort open staat', () => {
    const regel = ifRegel('build-and-deploy')
    expect(regel).toContain("github.ref == 'refs/heads/main'")
    expect(regel).toContain(POORT)
    // Beide voorwaarden moeten gelden, niet één van de twee.
    expect(regel).toContain('&&')
    expect(regel).not.toContain('||')
  })

  it('de poort hangt van een exacte waarde af, niet van "iets ingevuld"', () => {
    expect(deployYml).not.toMatch(/if:.*vars\.BUNNY_LIVEGANG_KLAAR\s*(\)|$|&&)/m)
    expect(deployYml).not.toContain("vars.BUNNY_LIVEGANG_KLAAR != ''")
  })

  it('de upload-stap staat in de job met de poort', () => {
    expect(jobBlok('build-and-deploy')).toContain('Upload naar de Storage Zone')
    for (const job of ['controle-live', 'poort-livegang']) {
      expect(jobBlok(job)).not.toContain('BUNNY_STORAGE_PASSWORD')
    }
  })

  it('controle-live hangt van de upload af', () => {
    expect(jobBlok('controle-live')).toMatch(/needs:\s*build-and-deploy/)
  })

  it('een gesloten poort is zichtbaar in de run, niet stil overgeslagen', () => {
    const regel = ifRegel('poort-livegang')
    expect(regel).toContain("vars.BUNNY_LIVEGANG_KLAAR != 'ja'")
    expect(jobBlok('poort-livegang')).toContain('::warning::')
  })

  it('bunny.md documenteert de poort in §0 en §4', () => {
    expect(bunnyMd).toContain('BUNNY_LIVEGANG_KLAAR')
    const paragraaf0 = bunnyMd.slice(bunnyMd.indexOf('## 0.'), bunnyMd.indexOf('## 1.'))
    expect(paragraaf0).toContain('BUNNY_LIVEGANG_KLAAR')
    const paragraaf4 = bunnyMd.slice(bunnyMd.indexOf('## 4.'), bunnyMd.indexOf('## 5.'))
    expect(paragraaf4).toContain('BUNNY_LIVEGANG_KLAAR')
  })
})

// #179: Signaleringsplan staat op /signaleringsplan/ van dezelfde Pull Zone (B-23, shell.md §1.1).
// De upload blijft achter dezelfde poort (zie hierboven); deze tests bewaken dat de app mee gaat,
// met de meta-CSP, dat geen index.html vóór zijn assets landt en dat de live controle het pad ziet.
describe('deploy.yml: Signaleringsplan op /signaleringsplan/ (#179)', () => {
  const stappen = (job: string) => jobBlok(job)

  it('een wijziging aan de app start een deploy', () => {
    const paths = deployYml.slice(deployYml.indexOf('    paths:'), deployYml.indexOf('  workflow_dispatch:'))
    expect(paths).toContain('"apps/signaleringsplan/**"')
  })

  it('de meta-CSP van de app wordt gecontroleerd vóór de upload', () => {
    const job = stappen('build-and-deploy')
    const csp = job.indexOf('npm run headers:build:signaleringsplan')
    expect(csp).toBeGreaterThan(job.indexOf('npm run build'))
    expect(csp).toBeLessThan(job.indexOf('Upload naar de Storage Zone'))
  })

  it('elke index.html gaat als laatste, die van de root helemaal op het einde', () => {
    const job = stappen('build-and-deploy')
    const upload = job.slice(job.indexOf('Upload naar de Storage Zone'))
    const eerst = upload.indexOf("find dist -type f ! -name index.html")
    const apps = upload.indexOf("find dist -mindepth 2 -type f -name index.html")
    const root = upload.lastIndexOf('upload index.html')
    expect(eerst).toBeGreaterThan(-1)
    expect(apps).toBeGreaterThan(eerst)
    expect(root).toBeGreaterThan(apps)
  })

  it('de job geeft de hash van de index en een asset van de app door aan controle-live', () => {
    const job = stappen('build-and-deploy')
    expect(job).toMatch(/sp-index-sha256: \$\{\{ steps\.manifest\.outputs\.sp-index-sha256 \}\}/)
    expect(job).toMatch(/sp-asset: \$\{\{ steps\.manifest\.outputs\.sp-asset \}\}/)
    expect(job).toContain('sha256sum dist/signaleringsplan/index.html')
    expect(job).toContain('cd dist/signaleringsplan && find assets -type f')
  })

  it('controle-live wacht op de nieuwe index van de app', () => {
    const job = stappen('controle-live')
    expect(job).toContain('$APP_URL/signaleringsplan/index.html')
    expect(job).toContain('needs.build-and-deploy.outputs.sp-index-sha256')
  })

  it('controle-live controleert de headers op het nieuwe pad en een 404 voor een onbekend pad (B-50)', () => {
    const regel = stappen('controle-live')
      .split('\n')
      .find((r) => r.includes('scripts/security-headers.mjs') && r.includes('--controleer'))
    expect(regel).toBeDefined()
    for (const pad of ['--pad /signaleringsplan/ ', '--pad /signaleringsplan/index.html', '--pad "$SP_ASSET"', '--pad /signaleringsplan/favicon.svg']) {
      expect(regel).toContain(pad)
    }
    expect(regel).toMatch(/--niet-gevonden \/signaleringsplan\/[a-z-]+/)
  })
})

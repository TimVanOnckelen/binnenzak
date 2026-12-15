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

// #108 (shell.md §8, C3): de samengevoegde deploy. De volgorde van de upload bepaalt of een live
// index.html ooit naar een bestand verwijst dat er nog niet staat, en controle-live moet elk pad
// zien dat de Edge Rules raakt.
describe('deploy.yml: samengevoegde build (#108)', () => {
  const upload = () => {
    const blok = jobBlok('build-and-deploy')
    return blok.slice(blok.indexOf('- name: Upload naar de Storage Zone'))
  }

  it('upload eerst alles behalve sw.js en de HTML, dan sw.js, dan gezinsplan/index.html, en index.html als laatste', () => {
    const stap = upload()
    const rest = stap.indexOf('find dist -type f ! -path dist/index.html ! -path dist/gezinsplan/index.html ! -path dist/sw.js')
    const sw = stap.indexOf('upload sw.js')
    const app = stap.indexOf('upload gezinsplan/index.html')
    const index = stap.indexOf('upload index.html')
    expect(rest).toBeGreaterThan(-1)
    expect(sw).toBeGreaterThan(rest)
    expect(app).toBeGreaterThan(sw)
    expect(index).toBeGreaterThan(app)
    // index.html is echt de laatste upload.
    expect(stap.slice(index + 'upload index.html'.length)).not.toMatch(/\bupload\s/)
  })

  it('weigert een onverwacht HTML-bestand in dist/ in plaats van het in de verkeerde volgorde te uploaden', () => {
    expect(upload()).toMatch(/find dist -type f -name '\*\.html' ! -path dist\/index\.html ! -path dist\/gezinsplan\/index\.html/)
  })

  it('het manifest geeft de SHA-256 van beide index.html\'s en een asset van de launcher en van Gezinsplan', () => {
    const blok = jobBlok('build-and-deploy')
    for (const output of ['index-sha256', 'gezinsplan-sha256', 'asset', 'gezinsplan-asset']) expect(blok).toContain(`${output}: \${{ steps.manifest.outputs.${output} }}`)
    expect(blok).toContain('sha256sum dist/gezinsplan/index.html')
    expect(blok).toContain('find gezinsplan/assets -type f')
  })

  it('controle-live wacht op beide index.html\'s en controleert elk pad uit shell.md §8, ook /sw.js', () => {
    const blok = jobBlok('controle-live')
    expect(blok).toContain('$APP_URL/index.html')
    expect(blok).toContain('$APP_URL/gezinsplan/index.html')
    const regel = blok.split('\n').find((r) => r.includes('scripts/security-headers.mjs --controleer'))
    expect(regel).toBeDefined()
    for (const pad of ['/gezinsplan/', '/gezinsplan/index.html', '"$ASSET"', '"$GEZINSPLAN_ASSET"', '/gezinsplan/favicon.svg', '/sw.js']) expect(regel).toContain(`--pad ${pad}`)
    // vite.svg zit niet meer in de build.
    expect(blok).not.toContain('/vite.svg')
  })

  it('controle-live eist de gewone CSP op /?x=/sw.js en /gezinsplan/?x=/sw.js (regel 8 triggert exact, niet op een patroon)', () => {
    const regel = jobBlok('controle-live')
      .split('\n')
      .find((r) => r.includes('scripts/security-headers.mjs --controleer'))
    // Enkele aanhalingstekens: bash mag ? en / niet als glob of iets anders lezen.
    for (const pad of ["'/?x=/sw.js'", "'/gezinsplan/?x=/sw.js'"]) expect(regel).toContain(`--pad ${pad}`)
  })

  it('controle-live eist een 404 op een onbekend pad onder /gezinsplan/ (B-50)', () => {
    const blok = jobBlok('controle-live')
    expect(blok).toMatch(/\$APP_URL\/gezinsplan\/bestaat-niet-/)
    expect(blok).toMatch(/!= "404"/)
  })

  it('de deploy draait ook de e2e van de shell en de verhuizing vóór de upload', () => {
    expect(jobBlok('build-and-deploy')).toContain('npm run e2e:shell')
  })
})

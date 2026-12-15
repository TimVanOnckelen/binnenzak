import { describe, expect, it } from 'vitest'
import deployYml from '../../../.github/workflows/deploy-site.yml?raw'
import { PAGINAS } from '../delen'

// T12 (spec website §4.6, §12.1, #110). De upload zet de site meteen publiek op het Bunny-domein.
// Zolang de PO de poort niet open zet (logging uit, routingfilter EU/EER, Edge Rules, mailbox in
// het register), mag er niets geüpload worden, ook niet bij een merge op main. Een tekstcontrole
// volstaat: wie de poort of de controles weghaalt, moet een rode test zien.

const POORT = "vars.BUNNY_SITE_LIVEGANG_KLAAR == 'ja'"
const UPLOAD = 'build-en-upload'

function jobBlok(job: string): string {
  const start = deployYml.indexOf(`\n  ${job}:\n`)
  expect(start, `job ${job} bestaat`).toBeGreaterThan(-1)
  const rest = deployYml.slice(start + 1)
  const volgende = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return volgende === -1 ? rest : rest.slice(0, volgende + 1)
}

function regel(job: string, sleutel: string): string {
  const r = jobBlok(job)
    .split('\n')
    .find((x) => x.startsWith(`    ${sleutel}:`))
  expect(r, `job ${job} heeft ${sleutel}`).toBeDefined()
  return r as string
}

/** Namen van de stappen in volgorde. */
const stappen = (job: string) => [...jobBlok(job).matchAll(/^ {6}- name: (.+)$/gm)].map((m) => m[1])

describe('deploy-site.yml (T12)', () => {
  it('de upload draait alleen op main en alleen als de poort exact ja is', () => {
    const r = regel(UPLOAD, 'if')
    expect(r).toContain("github.ref == 'refs/heads/main'")
    expect(r).toContain(POORT)
    expect(r).toContain('&&')
    expect(r).not.toContain('||')
    expect(deployYml).not.toMatch(/if:.*vars\.BUNNY_SITE_LIVEGANG_KLAAR\s*(\)|$|&&)/m)
  })

  it('de upload gebruikt de environment site-production', () => {
    expect(regel(UPLOAD, 'environment')).toMatch(/environment: site-production$/)
  })

  it('de workflow heeft alleen leesrechten', () => {
    expect(deployYml).toMatch(/^permissions:\n {2}contents: read\n/m)
    expect(deployYml).not.toMatch(/: write/)
  })

  it('gebruikt alleen het secret BUNNY_SITE_STORAGE_PASSWORD, en alleen in de upload-job', () => {
    const secrets = [...deployYml.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1])
    expect(new Set(secrets)).toEqual(new Set(['BUNNY_SITE_STORAGE_PASSWORD']))
    for (const job of ['poort-livegang', 'controle-live']) expect(jobBlok(job)).not.toContain('secrets.')
    expect(deployYml).not.toContain('BUNNY_STORAGE_PASSWORD: ${{ secrets.BUNNY_STORAGE_PASSWORD')
  })

  it('draait lint, tests, de guards, de build en de browsertests vóór de upload', () => {
    const s = stappen(UPLOAD)
    const upload = s.findIndex((n) => n.startsWith('Upload'))
    expect(upload).toBeGreaterThan(-1)
    for (const voor of ['Lint', 'Tests', 'Privacy-guard (bron)', 'Build', 'Site-guard', 'Browsertests van de site']) {
      const i = s.findIndex((n) => n.startsWith(voor))
      expect(i, voor).toBeGreaterThan(-1)
      expect(i, voor).toBeLessThan(upload)
    }
    expect(jobBlok(UPLOAD)).toContain('npm run guard:site')
    expect(jobBlok(UPLOAD)).toContain('scripts/bunny-upload.sh apps/site/dist')
  })

  it('een gesloten poort is zichtbaar in de run', () => {
    expect(regel('poort-livegang', 'if')).toContain("vars.BUNNY_SITE_LIVEGANG_KLAAR != 'ja'")
    expect(jobBlok('poort-livegang')).toContain('::warning::')
  })

  it('controle-live hangt van de upload af en doet L1 tot L4', () => {
    const blok = jobBlok('controle-live')
    expect(blok).toMatch(/needs: build-en-upload/)
    expect(blok).toContain('sha256sum') // L1
    expect(blok).toContain('--config hosting/site-security-headers.json --streng --controleer') // L2, met de live denylist
    expect(blok).toContain('npm run e2e:site') // L3
    expect(blok).toContain('SITE_URL') // L3 met de live site
    expect(blok).toContain('https://www.binnenzak.be/privacy.html') // L4
  })

  // #110, tweede review: een Edge Rule die alleen op één pad (of op het 404-antwoord) een NEL- of
  // Report-To-header zet, valt anders buiten L2. L3 ziet zulke rapporten niet als verzoek.
  it('L2 controleert elke pagina uit de sitemap en een echt 404-antwoord met --streng', () => {
    const l2 = jobBlok('controle-live')
      .split('\n')
      .find((x) => x.includes('scripts/security-headers.mjs') && x.includes('--controleer'))
    expect(l2, 'L2-regel').toBeDefined()
    const paden = [...(l2 as string).matchAll(/\s--pad\s+"?([^\s"]+)"?/g)].map((m) => m[1])
    // "/" en "/index.html" controleert het script altijd; de rest moet er expliciet staan.
    for (const p of PAGINAS) {
      if (p.href === '/') continue
      expect(paden, `L2 controleert ${p.href}`).toContain(p.href)
    }
    expect(paden).toContain('$CSS')
    expect(paden).toContain('/favicon.svg')
    const foutPaden = [...(l2 as string).matchAll(/\s--fout-pad\s+"?([^\s"]+)"?/g)].map((m) => m[1])
    expect(foutPaden.length).toBeGreaterThan(0)
    for (const f of foutPaden) expect(PAGINAS.some((p) => p.href === f), `${f} is geen bestaande pagina`).toBe(false)
  })

  // #110, derde review: zonder hash is "het foutpad toont onze eigen 404.html" een aanname. Een
  // foutpagina van Bunny die iets van een ander domein laadt, zou anders groen blijven.
  it('L2 vergelijkt de body van het foutpad met de SHA-256 van dist/404.html uit de build', () => {
    const blok = jobBlok('controle-live')
    const l2 = blok.split('\n').find((x) => x.includes('scripts/security-headers.mjs') && x.includes('--controleer')) as string
    expect(l2).toContain('--fout-sha256 "$FOUT_SHA256"')
    expect(blok).toMatch(/^ {10}FOUT_SHA256: \$\{\{ needs\.build-en-upload\.outputs\.fout-sha256 \}\}$/m)
    expect(regel(UPLOAD, 'outputs')).toBeDefined()
    expect(jobBlok(UPLOAD)).toMatch(/^ {6}fout-sha256: \$\{\{ steps\.manifest\.outputs\.fout-sha256 \}\}$/m)
    expect(jobBlok(UPLOAD)).toContain('echo "fout-sha256=$(sha256sum apps/site/dist/404.html | cut -d\' \' -f1)" >> "$GITHUB_OUTPUT"')
    // Een willekeurig foutpad per run: een 404 dat Bunny eerder in de cache zette, verbergt anders
    // een foutpagina of header die nu anders is.
    expect(l2).toMatch(/--fout-pad "\/[a-z-]+\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT\.html"/)
  })

  it('SITE_URL staat alleen in controle-live: anders test Playwright vóór de upload de live site', () => {
    const voor = deployYml.slice(0, deployYml.indexOf('\njobs:'))
    expect(voor).not.toContain('SITE_URL')
    expect(jobBlok('build-en-upload')).not.toContain('SITE_URL')
    expect(jobBlok('controle-live')).toMatch(/^ {6}SITE_URL: /m)
  })

  it('de workflow van de app blijft los: andere poort, andere environment, ander secret', () => {
    expect(deployYml).not.toContain('vars.BUNNY_LIVEGANG_KLAAR')
    expect(deployYml).not.toMatch(/environment: production$/m)
  })
})

// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import specMd from '../../../docs/specs/website.md?raw'
import kopHtml from '../delen/kop.html?raw'
import voetHtml from '../delen/voet.html?raw'
import { PAGINAS } from '../delen'

// T13 (spec website §2, §6.5, #110): de sitemap staat op vier plaatsen (de spec, de lijst in
// delen.ts die vite.config.ts als input gebruikt, de HTML-bestanden en de navigatie; de input van
// vite.config.ts zelf staat in viteConfig.test.ts, omdat esbuild niet in de jsdom-omgeving laadt). Een nieuwe
// pagina die op één plek ontbreekt, is een pagina die niet gebouwd, niet gelinkt of niet
// gedocumenteerd is.

// Als string: in de jsdom-omgeving is URL die van jsdom, en die aanvaardt node:fs niet.
const SITE = join(dirname(fileURLToPath(import.meta.url)), '..')
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

/** Pad en titel uit de tabel van spec §2. */
function sitemapUitSpec(): { bestand: string; titel: string }[] {
  const start = specMd.indexOf('## 2. Sitemap')
  const sectie = specMd.slice(start, specMd.indexOf('\n## 3.', start))
  const rijen = sectie.split('\n').filter((r) => /^\| `\//.test(r))
  return rijen.map((r) => {
    const [pad, titel] = r.split('|').slice(1, 3).map((c) => c.trim())
    const expliciet = /\(`([^`]+\.html)`\)/.exec(pad)?.[1]
    const bestand = expliciet ?? /`\/([^`]+)`/.exec(pad)?.[1] ?? ''
    return { bestand, titel }
  })
}

const spec = sitemapUitSpec()
const bestanden = readdirSync(SITE).filter((n) => n.endsWith('.html')).sort()

describe('sitemap (T13)', () => {
  it('spec §2 heeft negen pagina’s', () => {
    expect(spec.map((p) => p.bestand)).toEqual(['index.html', 'begeleiders.html', 'privacy.html', 'it-en-dpo.html', 'leveranciers.html', 'dpia.html', 'prijzen.html', 'toegankelijkheid.html', '404.html'])
  })

  it('PAGINAS in delen.ts is gelijk aan spec §2', () => {
    expect(PAGINAS.map((p) => p.bestand)).toEqual(spec.map((p) => p.bestand))
  })

  it('de HTML-bestanden in apps/site zijn precies de pagina’s uit de spec', () => {
    expect(bestanden).toEqual(spec.map((p) => p.bestand).sort())
  })

  it('de navigatie in delen/kop.html linkt naar de acht pagina’s (alles behalve 404)', () => {
    const doc = parse(kopHtml)
    const links = [...doc.querySelectorAll('nav a')].map((a) => a.getAttribute('href'))
    expect(links).toEqual(PAGINAS.filter((p) => p.bestand !== '404.html').map((p) => p.href))
  })

  it('de kop heeft een nav met aria-label en de link naar de app', () => {
    const doc = parse(kopHtml)
    expect(doc.querySelector('header nav')?.getAttribute('aria-label')).toBe('Hoofdmenu')
    expect(doc.querySelector('a[href="https://app.binnenzak.be/"]')).not.toBeNull()
  })

  it('de voet heeft één mailto-link naar een rol-adres op binnenzak.be en de waarschuwing over cliëntgegevens', () => {
    const doc = parse(voetHtml)
    const mail = [...doc.querySelectorAll('a[href^="mailto:"]')]
    expect(mail).toHaveLength(1)
    expect(mail[0].getAttribute('href')).toMatch(/^mailto:[a-z]+@binnenzak\.be$/)
    expect(mail[0].textContent).toMatch(/mailprogramma/)
    expect(doc.body.textContent).toMatch(/Stuur geen gegevens van cliënten per mail/)
    expect(doc.querySelector('a[href="/privacy.html"]')).not.toBeNull()
  })

  describe.each(spec)('$bestand', ({ bestand, titel }) => {
    const html = readFileSync(join(SITE, bestand), 'utf8')
    const doc = parse(html)

    it('heeft de titel uit spec §2', () => {
      expect(doc.title).toContain(titel)
    })

    it('heeft het skelet van spec §4.3', () => {
      expect(doc.documentElement.getAttribute('lang')).toBe('nl-BE')
      expect(doc.querySelector('a')?.getAttribute('href')).toBe('#inhoud')
      expect(doc.querySelector('main#inhoud')?.getAttribute('tabindex')).toBe('-1')
      expect(doc.querySelectorAll('h1')).toHaveLength(1)
      expect(doc.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer')
      expect(doc.querySelector('meta[name="viewport"]')).not.toBeNull()
      expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBeTruthy()
      expect(doc.querySelector('link[rel="stylesheet"]')?.getAttribute('href')).toBe('/src/site.css')
      expect(html).toContain('<!-- deel:kop -->')
      expect(html).toContain('<!-- deel:voet -->')
    })

    it('heeft geen sprong in de kopniveaus', () => {
      let vorige = 0
      for (const h of doc.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
        const niveau = Number(h.tagName[1])
        expect(niveau, h.textContent ?? '').toBeLessThanOrEqual(vorige + 1)
        vorige = niveau
      }
    })

    it('toont op /prijzen.html geen bedrag (Q-01, spec §3.5)', () => {
      if (bestand === 'prijzen.html') expect(html).not.toMatch(/€|&euro;|\bEUR\b/)
    })
  })
})

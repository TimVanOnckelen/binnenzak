import { describe, expect, it } from 'vitest'
import { PAGINAS, vervangDelen } from '../delen'

// T14 (spec website §4.3, #110): de gedeelde kop en voet komen via een kleine Vite-plugin in
// elke pagina. Een onbekende of ontbrekende plaatshouder moet de build laten falen: anders gaat
// er stil een pagina zonder navigatie of zonder het contactblok online.

const KOP = '<header><a class="logo" href="/">binnenzak</a><nav aria-label="Hoofdmenu"><a href="/">Start</a> <a href="/privacy.html">Privacy</a></nav></header>'
const VOET = '<footer>voet</footer>'
const delen = { kop: KOP, voet: VOET }
const pagina = (midden = '') => `<body>\n<!-- deel:kop -->\n<main></main>${midden}\n<!-- deel:voet -->\n</body>`

describe('vervangDelen (T14)', () => {
  it('vervangt kop en voet', () => {
    const uit = vervangDelen(pagina(), 'privacy.html', delen)
    expect(uit).toContain('<header>')
    expect(uit).toContain(VOET)
    expect(uit).not.toContain('deel:')
  })

  it('zet aria-current="page" alleen op de link van de huidige pagina in de navigatie', () => {
    const uit = vervangDelen(pagina(), 'privacy.html', delen)
    expect(uit).toContain('<a href="/privacy.html" aria-current="page">')
    expect(uit.match(/aria-current/g)).toHaveLength(1)
  })

  it('zet aria-current voor de start op de navigatielink, niet op het logo', () => {
    const uit = vervangDelen(pagina(), 'index.html', delen)
    expect(uit).toContain('<a class="logo" href="/">')
    expect(uit).toContain('<a href="/" aria-current="page">Start</a>')
    expect(uit.match(/aria-current/g)).toHaveLength(1)
  })

  it('zet geen aria-current op de 404-pagina', () => {
    expect(vervangDelen(pagina(), '404.html', delen)).not.toContain('aria-current')
  })

  it('gooit bij een onbekende plaatshouder', () => {
    expect(() => vervangDelen(pagina('<!-- deel:zijbalk -->'), 'privacy.html', delen)).toThrow(/onbekende plaatshouder/)
  })

  it('gooit bij een ontbrekende plaatshouder', () => {
    expect(() => vervangDelen('<body><!-- deel:kop --></body>', 'privacy.html', delen)).toThrow(/deel:voet/)
  })

  it('gooit bij een dubbele plaatshouder', () => {
    expect(() => vervangDelen(pagina('<!-- deel:kop -->'), 'privacy.html', delen)).toThrow(/deel:kop/)
  })

  it('gooit bij een pagina die niet in de sitemap staat', () => {
    expect(() => vervangDelen(pagina(), 'geheim.html', delen)).toThrow(/sitemap/)
  })

  it('gooit als de navigatie geen link naar de huidige pagina heeft', () => {
    const zonder = { kop: '<header><nav aria-label="Hoofdmenu"><a href="/">Start</a></nav></header>', voet: VOET }
    expect(() => vervangDelen(pagina(), 'privacy.html', zonder)).toThrow(/navigatie/)
  })

  it('elke pagina uit de sitemap heeft een pad', () => {
    for (const p of PAGINAS) expect(p.href.startsWith('/')).toBe(true)
  })
})

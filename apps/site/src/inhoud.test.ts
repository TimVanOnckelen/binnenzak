// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// #111: de inhoud van de pagina's. Bewaakt de regels van spec website §3.4 en §3.5.
const SITE = join(dirname(fileURLToPath(import.meta.url)), '..')
const paginas = readdirSync(SITE).filter((n) => n.endsWith('.html') && n !== '404.html')
const lees = (n: string) => new DOMParser().parseFromString(readFileSync(join(SITE, n), 'utf8'), 'text/html')

describe('inhoud (#111)', () => {
  for (const n of paginas) {
    describe(n, () => {
      const doc = lees(n)
      const tekst = doc.body.textContent ?? ''
      it('heeft geen plaatshouder meer', () => {
        expect(doc.querySelector('.plaatshouder')).toBeNull()
        expect(tekst).not.toMatch(/Tekst volgt/)
      })
      it('zegt nergens "wij verwerken niets" of een onhoudbare belofte', () => {
        expect(tekst).not.toMatch(/(wij|we) verwerken niets/i)
        expect(tekst).not.toMatch(/volledig anoniem|100\s?% veilig|AVG-gecertificeerd/i)
      })
      it('toont geen bedragen zolang #33 open is', () => {
        expect(tekst).not.toMatch(/€|\bEUR\b/)
      })
      it('heeft precies één h1 en geen overgeslagen koppenniveau', () => {
        const koppen = [...doc.querySelectorAll('h1,h2,h3,h4')].map((h) => Number(h.tagName[1]))
        expect(koppen.filter((k) => k === 1)).toHaveLength(1)
        koppen.forEach((k, i) => { if (i > 0) expect(k - koppen[i - 1]).toBeLessThanOrEqual(1) })
      })
      it('linkt alleen lokaal, naar de app of via mailto', () => {
        for (const a of doc.querySelectorAll('a[href]')) {
          const h = a.getAttribute('href') ?? ''
          expect(h.startsWith('/') || h.startsWith('#') || h.startsWith('https://app.binnenzak.be/') || h === 'mailto:hallo@binnenzak.be').toBe(true)
        }
      })
    })
  }

  // Review #111: "Europese leveranciers" als algemene bewering is niet gedekt zolang de
  // leveranciers voor de mailbox, de staffelmails en de boekhouding niet getoetst zijn
  // (leveranciersregister, ADR-0010 regel 1 en 2, ADR-0013 punt 4).
  it('beweert nergens zonder voorbehoud dat al onze leveranciers Europees zijn', () => {
    for (const n of paginas) {
      const t = lees(n).body.textContent ?? ''
      expect(t).not.toMatch(/(we|wij) werken (enkel |alleen )?met Europese leveranciers/i)
      expect(t).not.toMatch(/(al onze|elke) leverancier(s)? (is|zijn) Europees/i)
      // P8 is aangepast: het register is nog niet publiek, dus de site mag dat niet zeggen.
      expect(t).not.toMatch(/publiek (leveranciers)?register/i)
    }
  })

  it('de pagina voor IT en DPO zegt welke leveranciers nog niet getoetst zijn', () => {
    const t = (lees('it-en-dpo.html').body.textContent ?? '').replace(/\s+/g, ' ')
    expect(t).toMatch(/nog niet gekozen en nog niet getoetst/i)
    for (const rol of ['mailbox', 'staffel', 'boekhouding']) expect(t).toContain(rol)
  })

  it('de prijzenpagina noemt de staffels van B-29', () => {
    const t = lees('prijzen.html').body.textContent ?? ''
    for (const g of ['25', '100', '500']) expect(t).toContain(`tot ${g} actieve gebruikers`)
  })
})

// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import leveranciersMd from '../../../docs/specs/leveranciers.md?raw'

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
        expect(tekst).not.toMatch(/€|&euro;|\bEUR\b|\beuro\b/i)
      })
      it('heeft precies één h1 en geen overgeslagen koppenniveau', () => {
        const koppen = [...doc.querySelectorAll('h1,h2,h3,h4')].map((h) => Number(h.tagName[1]))
        expect(koppen.filter((k) => k === 1)).toHaveLength(1)
        koppen.forEach((k, i) => { if (i > 0) expect(k - koppen[i - 1]).toBeLessThanOrEqual(1) })
      })
      it('linkt alleen lokaal, naar de app of via mailto', () => {
        for (const a of doc.querySelectorAll('a[href]')) {
          const h = a.getAttribute('href') ?? ''
          // '//' is een protocol-relatieve link naar een andere host en wordt dus geweigerd.
          expect((h.startsWith('/') && !h.startsWith('//')) || h.startsWith('#') || h.startsWith('https://app.binnenzak.be/') || h === 'mailto:hallo@binnenzak.be').toBe(true)
        }
      })
    })
  }

  // Review #111: "Europese leveranciers" en "publiek register" als algemene bewering zijn niet
  // gedekt (leveranciersregister, ADR-0010, spec website P7, P8 en P15). Bunny.net en Vimexx zijn
  // al gekozen terwijl hun toets (E1 tot E5) nog loopt. Aanpak: regexen op varianten, per alinea
  // (p of li) en niet op letterlijke zinnen, zodat een herformulering ook faalt.
  //  - "(publiek|openbaar) register" mag alleen in een alinea die naar /leveranciers.html linkt;
  //  - een absolute bewering over Europese leveranciers mag alleen als ze als regel is geformuleerd:
  //    de alinea noemt dan ADR-0010 en het woord "regel".
  const PUBLIEK_REGISTER = /(publieke?|openbaar|openbare) (leveranciers)?register|register is (publiek|openbaar)/i
  const ABSOLUUT_EUROPEES = [
    /(we|wij) werken (enkel |alleen |uitsluitend )?met (echt )?Europese leveranciers/i,
    /(onze|alle|al onze|enkel|alleen|elke|iedere) (echte? )?leveranciers? (is|zijn) (echt )?Europees/i,
    /(onze|alle|al onze|elke|iedere) leveranciers?\b[^.]{0,80}moet(en)? (echt )?Europees zijn/i,
    /moet(en)? (echt )?Europees zijn/i,
    /(al|alle) (onze )?leveranciers[^.]{0,40}(allemaal|allen) Europees/i,
  ]
  function leveranciersSchendingen(alineas: { tekst: string; linktNaarLeveranciers: boolean }[]): string[] {
    const fouten: string[] = []
    for (const { tekst, linktNaarLeveranciers } of alineas) {
      const t = tekst.replace(/\s+/g, ' ').trim()
      if (PUBLIEK_REGISTER.test(t) && !linktNaarLeveranciers) fouten.push(`register zonder link naar /leveranciers.html: ${t}`)
      const alsRegel = /ADR-0010/.test(t) && /\bregel\b/i.test(t)
      if (!alsRegel && ABSOLUUT_EUROPEES.some((re) => re.test(t))) fouten.push(`absolute bewering over Europese leveranciers: ${t}`)
    }
    return fouten
  }
  const alineasVan = (n: string) =>
    [...lees(n).querySelectorAll('p, li')].map((e) => ({ tekst: e.textContent ?? '', linktNaarLeveranciers: e.querySelector('a[href="/leveranciers.html"]') !== null }))

  it('beweert nergens zonder voorbehoud dat al onze leveranciers Europees zijn, en noemt het register alleen met een link', () => {
    for (const n of paginas) expect(leveranciersSchendingen(alineasVan(n)), n).toEqual([])
  })

  it('de controle zelf vangt de verboden varianten en laat de eerlijke formulering toe', () => {
    const a = (tekst: string, linktNaarLeveranciers = false) => [{ tekst, linktNaarLeveranciers }]
    for (const slecht of [
      'We werken met Europese leveranciers.',
      'Onze leveranciers zijn Europees.',
      'Elke leverancier die gegevens verwerkt, moet echt Europees zijn.',
      'Alle leveranciers moeten Europees zijn.',
      'Het publieke register bevat alles.',
      'Het register is openbaar.',
      'Ons openbaar register staat online.',
    ]) expect(leveranciersSchendingen(a(slecht)), slecht).not.toEqual([])
    expect(leveranciersSchendingen(a('Onze regel (ADR-0010) is dat elke leverancier echt Europees moet zijn. Dat is een regel, geen bewering.'))).toEqual([])
    expect(leveranciersSchendingen(a('Lees het publieke register op de leverancierspagina.', true))).toEqual([])
  })

  it('privacy en IT-en-DPO verwijzen naar /leveranciers.html en beloven geen register "op aanvraag" of "met de broncode"', () => {
    for (const n of ['privacy.html', 'it-en-dpo.html']) {
      const doc = lees(n)
      expect(doc.querySelector('a[href="/leveranciers.html"]'), n).not.toBeNull()
      const t = (doc.body.textContent ?? '').replace(/\s+/g, ' ')
      expect(t, n).not.toMatch(/register[^.]{0,60}(op aanvraag|samen met de broncode|nog niet publiek)/i)
      expect(t, n).not.toMatch(/vraag je (het )?op/i)
    }
  })

  it('geen jargon voor begeleiders: staffel, tenant-ID, gebruikers-ID of pseudoniem', () => {
    for (const n of paginas) {
      const t = lees(n).body.textContent ?? ''
      expect(t, n).not.toMatch(/staffel|tenant-?ID|gebruikers-?ID|pseudoniem|pseudonieme/i)
    }
  })

  it('schrijft binnenzak altijd met een kleine letter', () => {
    for (const n of paginas) expect(lees(n).body.textContent ?? '', n).not.toMatch(/\bBinnenzak\b(?!\.be)/)
  })

  describe('leveranciers.html (B-45)', () => {
    const doc = lees('leveranciers.html')
    const tekst = (doc.body.textContent ?? '').replace(/\s+/g, ' ')

    /** Namen uit de eerste kolom van de registertabellen (Leverancier of Dienst), zonder opmaak en toelichting. */
    function registerNamen(): string[] {
      const regels = leveranciersMd.split('\n')
      const namen: string[] = []
      let actief = false
      for (const r of regels) {
        if (!r.startsWith('|')) { actief = false; continue }
        const cellen = r.split('|').slice(1, -1).map((c) => c.trim())
        if (cellen[0] === 'Leverancier' || cellen[0] === 'Dienst') { actief = true; continue }
        if (!actief || /^-+$/.test(cellen[0].replace(/\|/g, '')) || /^:?-+:?$/.test(cellen[0])) continue
        // "**Bunny.net** (BunnyWay d.o.o., SI)" wordt "Bunny.net"; "Microsoft 365 / Entra ID / Graph" wordt "Microsoft 365".
        const naam = cellen[0].replace(/\*\*/g, '').split(' (')[0].split(' / ')[0].trim()
        if (naam) namen.push(naam)
      }
      return [...new Set(namen)]
    }

    it('noemt elke leverancier uit de tabellen van leveranciers.md (een nieuwe rij valt zo op)', () => {
      const namen = registerNamen()
      // Vangnet: als het ontleden stilletjes minder vindt, faalt de test hier en niet pas bij een gemiste rij.
      expect(namen).toEqual(expect.arrayContaining([
        'Bunny.net', 'Scaleway', 'Vimexx', 'Mailgun', 'Scaleway Transactional Email', 'Brevo', 'Facturatie',
        'GitHub', 'Anthropic', "Let's Encrypt", 'npm-registry', 'Cloudflare', 'Vercel', 'Microsoft 365', 'Google Workspace',
      ]))
      for (const naam of namen) expect(tekst, `leveranciers.html noemt "${naam}" niet`).toContain(naam)
    })

    it('zegt eerlijk dat de toets van Bunny.net en Vimexx nog loopt en noemt niemand "getoetst"', () => {
      expect(tekst).toMatch(/toets loopt nog/i)
      expect(tekst).toMatch(/kandidaat, nog niet gekozen/i)
      // Zolang E1 tot E5 nergens allemaal aangetoond zijn, mag geen enkele leverancier "getoetst" heten.
      const alleVijf = leveranciersMd.split('\n').filter((r) => r.startsWith('| **')).some((r) => (r.match(/\| ✅/g) ?? []).length >= 5)
      if (!alleVijf) expect(tekst).toMatch(/geldt dat voor geen enkele leverancier/i)
    })

    it('bevat geen configuratiedetails', () => {
      const html = readFileSync(join(SITE, 'leveranciers.html'), 'utf8')
      expect(html).not.toMatch(/BUNNY_|LICENSE_|LOG_PEPPER|DATABASE_|API-?sleutel|secret|password|wachtwoord|b-cdn\.net|binnenzak-site|storage\.bunnycdn|Pull Zone|Storage Zone|Edge Rule/i)
    })
  })

  it('de pagina voor IT en DPO zegt welke leveranciers nog niet getoetst zijn', () => {
    const t = (lees('it-en-dpo.html').body.textContent ?? '').replace(/\s+/g, ' ')
    expect(t).toMatch(/nog niet gekozen en nog niet getoetst/i)
    expect(t).toMatch(/nog geen verwerker/i)
    for (const rol of ['mailbox', 'prijsklasse', 'boekhouding']) expect(t).toContain(rol)
  })

  it('de prijzenpagina noemt de prijsklassen van B-29', () => {
    const t = lees('prijzen.html').body.textContent ?? ''
    for (const g of ['25', '100', '500']) expect(t).toContain(`tot ${g} actieve gebruikers`)
  })
})

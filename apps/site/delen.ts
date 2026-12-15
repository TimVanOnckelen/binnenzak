import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { Plugin } from 'vite'

/*
 * Sitemap en gedeelde delen van binnenzak.be (#110, spec docs/specs/website.md §2 en §4.3).
 *
 * Waarom geen templatetaal of static site generator: één ontwikkelaar (B-13) en ADR-0014 punt 6.
 * Twee plaatshouders, `<!-- deel:kop -->` en `<!-- deel:voet -->`, volstaan. Alles wat daarvan
 * afwijkt, laat de build falen: een pagina zonder kop heeft geen navigatie, een pagina zonder
 * voet heeft geen contactblok met de waarschuwing over cliëntgegevens (spec §6.4).
 */

export interface Pagina {
  bestand: string
  href: string
}

/** Volgorde = volgorde van spec §2 en van de navigatie. pages.test.ts (T13) bewaakt beide. */
export const PAGINAS: readonly Pagina[] = [
  { bestand: 'index.html', href: '/' },
  { bestand: 'begeleiders.html', href: '/begeleiders.html' },
  { bestand: 'privacy.html', href: '/privacy.html' },
  { bestand: 'it-en-dpo.html', href: '/it-en-dpo.html' },
  { bestand: 'leveranciers.html', href: '/leveranciers.html' },
  { bestand: 'dpia.html', href: '/dpia.html' },
  { bestand: 'prijzen.html', href: '/prijzen.html' },
  { bestand: 'toegankelijkheid.html', href: '/toegankelijkheid.html' },
  { bestand: '404.html', href: '/404.html' },
]

const PLAATSHOUDER = /<!--\s*deel:([^\s>-]*)\s*-->/g
const BEKEND = ['kop', 'voet'] as const
type Deel = (typeof BEKEND)[number]

/**
 * Vervangt de plaatshouders en zet aria-current="page" op de navigatielink van de pagina.
 * Pure functie, zodat delen.test.ts (T14) ze zonder Vite kan testen.
 */
export function vervangDelen(html: string, bestand: string, delen: Record<Deel, string>): string {
  const pagina = PAGINAS.find((p) => p.bestand === bestand)
  if (!pagina) throw new Error(`delen: ${bestand} staat niet in de sitemap (delen.ts, spec §2)`)

  const geteld = new Map<string, number>()
  for (const m of html.matchAll(PLAATSHOUDER)) {
    if (!(BEKEND as readonly string[]).includes(m[1])) throw new Error(`delen: onbekende plaatshouder deel:${m[1]} in ${bestand}`)
    geteld.set(m[1], (geteld.get(m[1]) ?? 0) + 1)
  }
  for (const deel of BEKEND) {
    if (geteld.get(deel) !== 1) throw new Error(`delen: ${bestand} moet precies één <!-- deel:${deel} --> hebben`)
  }

  let kop = delen.kop
  if (bestand !== '404.html') {
    // Alleen binnen <nav>: het logo linkt ook naar "/", maar is niet de navigatielink van de start.
    const start = kop.indexOf('<nav')
    const eind = kop.indexOf('</nav>', start)
    const link = `<a href="${pagina.href}"`
    const plek = start === -1 ? -1 : kop.indexOf(link, start)
    if (plek === -1 || plek > eind) throw new Error(`delen: de navigatie in delen/kop.html heeft geen link naar ${pagina.href}`)
    kop = `${kop.slice(0, plek + link.length)} aria-current="page"${kop.slice(plek + link.length)}`
  }

  return html.replace(PLAATSHOUDER, (_m, deel: Deel) => (deel === 'kop' ? kop : delen.voet).trimEnd())
}

/** Vite-plugin: leest delen/kop.html en delen/voet.html bij elke pagina opnieuw (ook in dev). */
export function delenPlugin(map: URL): Plugin {
  const lees = (naam: string) => readFileSync(new URL(`delen/${naam}.html`, map), 'utf8')
  return {
    name: 'binnenzak-site-delen',
    transformIndexHtml: {
      // Vóór de eigen verwerking van Vite, zodat ook links in de delen als gewone HTML behandeld worden.
      order: 'pre',
      handler(html, ctx) {
        return vervangDelen(html, basename(ctx.filename), { kop: lees('kop'), voet: lees('voet') })
      },
    },
  }
}

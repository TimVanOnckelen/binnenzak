/*
 * Beeldexport (PNG, SVG) en download, gedeeld door de mindmap en de nieuwe weergaven (#161,
 * docs/specs/weergaven.md §9). Eén route via `html-to-image` en het ingebedde lettertype
 * (`fontEmbedCSS`), zodat een export offline hetzelfde toont en niets van het netwerk haalt (ADR-0001).
 */
import { toPng, toSvg } from 'html-to-image'
import { fontEmbedCSS } from '@binnenzak/ui'

/** Tijdelijke klasse op het vlak tijdens de export: wit blad, donkere tekst, niets bijgesneden (app.css). */
export const EXPORT_KLASSE = 'weergave-exporteren'

/** De export is altijd een licht blad, ook in het donkere thema. */
export const EXPORT_ACHTERGROND = '#ffffff'

const BEDIENING = 'button, select, input, textarea, [role="button"], .view-switch, .wiel-knop'

/** Bedieningselementen komen niet in de export: html-to-image slaat een knooppunt over als dit `false` geeft. */
export const exportFilter = (n: Node): boolean => !(n instanceof Element && n.matches(BEDIENING))

export const download = (href: string, name: string) => {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export const bestandsBasis = (naam: string) => `${(naam || 'plan').trim().replace(/[^\p{L}\p{N}_-]+/gu, '-')}-gezinsplan`

export type ExportFormaat = 'png' | 'svg'

/*
 * Grenzen van het canvas waarin html-to-image de PNG tekent. Waarom: boven de grens van de browser geeft
 * het canvas geen fout maar een leeg beeld (`data:,`). Safari (macOS en iOS/iPadOS) staat hoogstens
 * 16 777 216 pixels per canvas toe (4096 x 4096) en hoogstens 16 384 px per zijde in Chromium en Firefox.
 * We blijven er met wat marge onder, omdat iOS ook het geheugen van alle open canvassen samen telt.
 */
export const MAX_CANVAS_PIXELS = 16_000_000
export const MAX_CANVAS_ZIJDE = 16_000

/**
 * De pixelRatio voor een PNG: 300 dpi voor de paginabreedte, hoogstens 3x, en nooit zo groot dat het canvas
 * (breedte x hoogte x ratio²) of een van de zijden boven de grens van de browser komt. Bij een heel groot
 * vlak mag de ratio onder 1 zakken: een kleiner beeld is beter dan een leeg bestand.
 */
export function pngPixelRatio(width: number, height: number, paginaBreedteMm = 210): number {
  if (!(width > 0 && height > 0)) return 2
  const dpi = Math.min(3, Math.max(1, ((paginaBreedteMm / 25.4) * 300) / width))
  const oppervlak = Math.sqrt(MAX_CANVAS_PIXELS / (width * height))
  const zijde = MAX_CANVAS_ZIJDE / Math.max(width, height)
  // Naar beneden afgerond: een afrondingsfout naar boven mag het canvas niet net over de grens duwen.
  return Math.floor(Math.min(dpi, oppervlak, zijde) * 1000) / 1000
}

/** Een geslaagde export is een data-URL van het verwachte type met inhoud; een mislukt canvas geeft `data:,`. */
const geldigBeeld = (url: unknown, formaat: ExportFormaat): url is string =>
  typeof url === 'string' &&
  (formaat === 'png' ? /^data:image\/png;base64,[A-Za-z0-9+/]/.test(url) : /^data:image\/svg\+xml[;,]/.test(url) && url.length > 'data:image/svg+xml;charset=utf-8,'.length)

/** Fout zonder inhoud van het plan: de melding en de log noemen alleen het formaat (ADR-0001). */
export class ExportMisluktFout extends Error {
  constructor(formaat: ExportFormaat) {
    super(`Beeldexport ${formaat} gaf geen geldig beeld`)
    this.name = 'ExportMisluktFout'
  }
}

/**
 * Maakt een data-URL van het vlak van een weergave, met de volledige inhoud (ook wat op het scherm
 * wegscrolt). `paginaBreedteMm` bepaalt de resolutie van een PNG (zie `pngPixelRatio`). Gooit `ExportMisluktFout`
 * als het resultaat geen bruikbaar beeld is.
 */
export async function beeldVanWeergave(node: HTMLElement, formaat: ExportFormaat, paginaBreedteMm = 210): Promise<string> {
  node.classList.add(EXPORT_KLASSE)
  try {
    const width = Math.max(node.scrollWidth, node.offsetWidth)
    const height = Math.max(node.scrollHeight, node.offsetHeight)
    const opties = {
      backgroundColor: EXPORT_ACHTERGROND,
      fontEmbedCSS: fontEmbedCSS(),
      filter: exportFilter,
      style: { transform: 'none' },
      ...(width > 0 && height > 0 ? { width, height } : {}),
    }
    const url = formaat === 'svg' ? await toSvg(node, opties) : await toPng(node, { ...opties, pixelRatio: pngPixelRatio(width, height, paginaBreedteMm) })
    // Waarom controleren: een te groot of mislukt canvas geeft geen fout, maar een leeg bestand. De aanroeper
    // (App.tsx, `run`) toont dan de foutmelding in plaats van een lege download.
    if (!geldigBeeld(url, formaat)) throw new ExportMisluktFout(formaat)
    return url
  } finally {
    node.classList.remove(EXPORT_KLASSE)
  }
}

export async function exporteerWeergave(node: HTMLElement, formaat: ExportFormaat, bestandsnaam: string, paginaBreedteMm?: number) {
  download(await beeldVanWeergave(node, formaat, paginaBreedteMm), `${bestandsnaam}.${formaat}`)
}

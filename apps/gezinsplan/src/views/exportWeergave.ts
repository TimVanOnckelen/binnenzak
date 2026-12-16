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

/**
 * Maakt een data-URL van het vlak van een weergave, met de volledige inhoud (ook wat op het scherm
 * wegscrolt). `paginaBreedteMm` bepaalt de resolutie van een PNG (300 dpi voor dat papier, hoogstens 3x).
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
    if (formaat === 'svg') return await toSvg(node, opties)
    const pixelRatio = width > 0 ? Math.min(3, Math.max(1, ((paginaBreedteMm / 25.4) * 300) / width)) : 2
    return await toPng(node, { ...opties, pixelRatio })
  } finally {
    node.classList.remove(EXPORT_KLASSE)
  }
}

export async function exporteerWeergave(node: HTMLElement, formaat: ExportFormaat, bestandsnaam: string, paginaBreedteMm?: number) {
  download(await beeldVanWeergave(node, formaat, paginaBreedteMm), `${bestandsnaam}.${formaat}`)
}

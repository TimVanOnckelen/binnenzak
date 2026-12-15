// `?inline` geeft een data-URL die bij de build in de bundel zit: geen verzoek, ook niet naar
// onszelf (de CSP laat connect-src niet op 'self' staan), en dus niets dat de browser verlaat.
import regular from '@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2?inline'
import semibold from '@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-600-normal.woff2?inline'
import bold from '@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff2?inline'

export const FONT_FAMILY = 'Atkinson Hyperlegible Next'

const face = (weight: number, src: string) =>
  `@font-face{font-family:'${FONT_FAMILY}';font-style:normal;font-weight:${weight};font-display:swap;src:url(${src}) format('woff2');}`

/**
 * CSS met het lettertype ingebed als data-URL, voor de optie `fontEmbedCSS` van html-to-image.
 * Zonder dit zoekt html-to-image de @font-face-regels zelf op in de stylesheets en haalt de
 * bestanden op via het netwerk; een geëxporteerde SVG zou het lettertype dan missen of bij het
 * openen offline terugvallen op een systeemlettertype. Alleen de gewichten die de app gebruikt.
 */
export function fontEmbedCSS(): string {
  return [face(400, regular), face(600, semibold), face(700, bold)].join('\n')
}

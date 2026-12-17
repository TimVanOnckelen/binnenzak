import DOMPurify, { type Config } from 'dompurify'
import { normalizeBeperkt } from './beperkt'

/*
 * HTML sanitizing for rich text in a plan (issue #51).
 *
 * Plan content can come from an untrusted .gpl file, so it is treated as hostile HTML.
 * We rely on DOMPurify (audited, runs locally, no network traffic: ADR-0001) instead
 * of our own parser, and configure it as a strict allowlist that matches what the
 * tiptap editor in RichText.tsx produces. Anything else is removed.
 *
 * This runs both on import (normalizePlan) and at render time (PlanPreview, RichText):
 * defence in depth against mXSS / parser differences and against code paths that
 * bypass normalizePlan.
 */

// Own instance so our hooks never affect another DOMPurify user in the bundle.
const purify = DOMPurify(window)
// Eén instantie per profiel: de hooks van `gezinsplan` raken `beperkt` zo nooit.
const purifyBeperkt = DOMPurify(window)

/** `gezinsplan`: de volledige opmaakset. `beperkt`: p, br, strong, em, ul, li, spec signaleringsplan §3.3.1. */
export type SanitizeProfile = 'gezinsplan' | 'beperkt'

/*
 * Only embedded raster images (ADR-0003 punt 6). Any URL that is not a data-URL would
 * make the browser contact a third party when the plan is opened, revealing that it is
 * being viewed (privacy leak, #4). SVG is excluded because it can carry script and
 * external references; base64 is required so no markup can hide in the payload.
 */
const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i

export const isSafeImageDataUrl = (src: unknown): src is string =>
  typeof src === 'string' && SAFE_IMAGE_DATA_URL.test(src)

/*
 * Links: only web, mail and phone. Relative URLs make no sense in a local-first file
 * and every other scheme (javascript:, vbscript:, data:, file:, ...) is refused.
 * DOMPurify strips whitespace/control characters before testing this regexp.
 */
const ALLOWED_URI_REGEXP = /^(?:https?:|mailto:|tel:)/i

/*
 * Column widths of tiptap tables. Older tiptap output wrote them as `style="width: 100px;"`
 * on <table> and <col>; richTextExtensions now writes a `width` attribute instead.
 * Why no style at all: CSS url()/image-set() can load external resources, and the CSP
 * (style-src 'self', #2) blocks style attributes anyway, so they never applied and only caused
 * violations. A presentational width attribute is not CSS, so the CSP leaves it alone.
 * We only convert a style that consists solely of pixel widths; anything else is dropped whole.
 */
const SAFE_TABLE_STYLE = /^\s*(?:(?:min-)?width:\s*\d{1,5}(?:\.\d+)?px;?\s*)+$/i
// `width` but not `min-width`: the start of the string or a `;` must precede it.
const STYLE_WIDTH = /(?:^|;)\s*width:\s*(\d{1,5})(?:\.\d+)?px/i
const WIDTH = /^\d{1,5}$/
const WIDTH_TAGS = new Set(['table', 'col'])
const NUMERIC_ATTRS = new Set(['colspan', 'rowspan'])
// tiptap writes one width per spanned column, comma separated.
const COLWIDTH = /^\d{1,5}(?:,\d{1,5})*$/

const CONFIG: Config & { RETURN_TRUSTED_TYPE: false } = {
  ALLOWED_TAGS: [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
    'ul', 'ol', 'li',
    'h1', 'h2', 'h3',
    'blockquote', 'code', 'pre', 'hr',
    'a', 'img',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'colgroup', 'col',
  ],
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'colwidth', 'width', 'target', 'rel'],
  ALLOWED_URI_REGEXP,
  // DOMPurify tests every allowed attribute that is not marked "URI safe" against
  // ALLOWED_URI_REGEXP. These are not URLs, so mark them safe; their values are
  // validated in the hook below instead.
  ADD_URI_SAFE_ATTR: ['colspan', 'rowspan', 'colwidth', 'width', 'target', 'rel'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  // Unknown wrappers (div, span, font, ...) are unwrapped so their text survives.
  // Content of script/style/template etc. is still dropped (DOMPurify FORBID_CONTENTS).
  KEEP_CONTENT: true,
  RETURN_TRUSTED_TYPE: false,
}

// Runs before the attribute loop, so the new width attribute is validated like any other.
purify.addHook('beforeSanitizeAttributes', (node) => {
  if (!(node instanceof Element) || !WIDTH_TAGS.has(node.nodeName.toLowerCase())) return
  const style = node.getAttribute('style')
  if (style === null || node.hasAttribute('width') || !SAFE_TABLE_STYLE.test(style)) return
  const width = STYLE_WIDTH.exec(style)?.[1]
  if (width) node.setAttribute('width', width)
})

purify.addHook('uponSanitizeAttribute', (node, data) => {
  const tag = node.nodeName.toLowerCase()
  if (data.attrName === 'width') {
    data.keepAttr = WIDTH_TAGS.has(tag) && WIDTH.test(data.attrValue)
  } else if (data.attrName === 'src') {
    data.keepAttr = tag === 'img' && isSafeImageDataUrl(data.attrValue)
  } else if (NUMERIC_ATTRS.has(data.attrName)) {
    data.keepAttr = /^\d{1,4}$/.test(data.attrValue)
  } else if (data.attrName === 'colwidth') {
    data.keepAttr = COLWIDTH.test(data.attrValue)
  } else if (data.attrName === 'target') {
    // Other targets could address a named window/frame of another page.
    data.keepAttr = tag === 'a' && data.attrValue === '_blank'
  }
})

/*
 * Number of <img> elements removed during the current sanitize() call. DOMPurify runs
 * synchronously and JS is single-threaded, so a module-level counter cannot mix up two calls.
 * Why count at all: the removal itself is the security guarantee, but silently dropping
 * images is data loss from the user's point of view (#4). The UI uses the count to say so.
 */
let removedImages = 0

purify.addHook('afterSanitizeAttributes', (node) => {
  const tag = node.nodeName.toLowerCase()
  if (tag === 'img' && !node.hasAttribute('src')) {
    // An image without an allowed source is removed entirely instead of left as a broken box.
    removedImages++
    node.remove()
  } else if (tag === 'a') {
    // Never give the opened page a handle to this window nor leak where the link was clicked.
    // Same value as tiptap writes, so editor output round-trips unchanged.
    node.setAttribute('rel', 'noopener noreferrer nofollow')
  }
})

export interface SanitizeReport {
  html: string
  /**
   * <img> elements dropped because their source was not an embedded raster data-URL
   * (external URL, SVG, missing src). Only <img> is counted: other image vectors (svg
   * <image>, <picture>, CSS) are removed as well but are not something the editor produces.
   */
  removedImages: number
}

/*
 * Profiel `beperkt` (signaleringsplan §3.3.1): geen enkel attribuut, dus nooit een URL en
 * nooit iets dat de browser ophaalt (ADR-0001). Andere tags vallen weg, hun tekst blijft.
 * De structuur (één niveau opsomming, li met alleen p) wordt na het filteren rechtgezet.
 */
const CONFIG_BEPERKT: Config & { RETURN_DOM_FRAGMENT: true } = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'ul', 'li'],
  ALLOWED_ATTR: [],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  KEEP_CONTENT: true,
  RETURN_DOM_FRAGMENT: true,
}

/** Like sanitizeHtml, but also reports how many images were removed. */
export function sanitizeHtmlReport(html: unknown, profile: SanitizeProfile = 'gezinsplan'): SanitizeReport {
  // Deliberately no String(html): an object's toString() could smuggle in markup.
  if (typeof html !== 'string' || html === '') return { html: '', removedImages: 0 }
  if (profile === 'beperkt') {
    const fragment = purifyBeperkt.sanitize(html, CONFIG_BEPERKT)
    // Waarom: DOMPurify geeft null als er geen DOM is; dan blijft er niets veilig over.
    if (!fragment) return { html: '', removedImages: 0 }
    return { html: normalizeBeperkt(fragment), removedImages: 0 }
  }
  removedImages = 0
  const clean = purify.sanitize(html, CONFIG)
  return { html: clean, removedImages }
}

/** Returns `html` reduced to the safe subset of `profile`. Non-strings yield ''. */
export function sanitizeHtml(html: unknown, profile: SanitizeProfile = 'gezinsplan'): string {
  return sanitizeHtmlReport(html, profile).html
}

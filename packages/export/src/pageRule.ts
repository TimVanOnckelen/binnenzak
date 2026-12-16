export type PageSize = 'A4' | 'A3'
export type PageOrientation = 'landscape' | 'portrait'

/*
 * Paper size for printing (#2).
 *
 * Why not a <style> element: the CSP `style-src 'self'` blocks every inline <style>, and we
 * do not want 'unsafe-inline' (it would also allow injected CSS that loads external URLs).
 * Why not named pages (`@page a4 {…}` + `page: a4`) in app.css: the `page` property is only
 * recent in Safari, and Mac/iPad with Safari is a target platform (B-06).
 * A constructed stylesheet (CSSOM) is not subject to style-src, so it keeps the CSP strict
 * while supporting every browser with adoptedStyleSheets (Safari 16.4+, Chrome, Firefox).
 */

// Only these literal values ever reach the CSS text: pageSize/orientation come from React
// state, but they are restored from localStorage, which we treat as untrusted input.
const SIZES: Record<PageSize, string> = { A4: 'A4', A3: 'A3' }
const ORIENTATIONS: Record<PageOrientation, string> = { landscape: 'landscape', portrait: 'portrait' }

export function pageRuleCss(size: PageSize, orientation: PageOrientation): string {
  const s = Object.hasOwn(SIZES, size) ? SIZES[size] : SIZES.A4
  const o = Object.hasOwn(ORIENTATIONS, orientation) ? ORIENTATIONS[orientation] : ORIENTATIONS.landscape
  return `@page { size: ${s} ${o}; margin: 8mm; }`
}

/**
 * Adds the @page rule to the document until the returned function is called.
 * Without support for constructed stylesheets the browser's default paper size is used;
 * printing still works, only the orientation is not preselected.
 */
export function applyPageRule(size: PageSize, orientation: PageOrientation, doc: Document = document): () => void {
  if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in doc)) return () => {}
  let sheet: CSSStyleSheet
  try {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(pageRuleCss(size, orientation))
  } catch {
    return () => {}
  }
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
  return () => {
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet)
  }
}

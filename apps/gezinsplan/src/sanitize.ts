import { sanitizeHtml as sanitize, sanitizeHtmlReport as sanitizeReport, type SanitizeReport } from '@binnenzak/richtext'

/*
 * De sanitizer woont sinds #200 in @binnenzak/richtext (B-61). Gezinsplan gebruikt het profiel
 * `gezinsplan`: de volledige opmaakset, ongewijzigd. Deze dunne laag houdt de imports en de
 * mocks in de app gelijk.
 */
export { isSafeImageDataUrl, type SanitizeReport } from '@binnenzak/richtext'

export const sanitizeHtmlReport = (html: unknown): SanitizeReport => sanitizeReport(html, 'gezinsplan')

/** Returns `html` reduced to the safe subset the editor uses. Non-strings yield ''. */
export const sanitizeHtml = (html: unknown): string => sanitize(html, 'gezinsplan')

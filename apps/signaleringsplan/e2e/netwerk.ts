import { expect, type Page } from '@playwright/test'

/*
 * Netwerkbewaker voor de e2e van Signaleringsplan (#190, ADR-0001). Alleen fictieve gegevens.
 *
 * Een verzoek mag alleen naar de eigen origin (localhost), of naar een domein uit de CSP van
 * hosting/security-headers.json (Microsoft, Google en onze licentie-API). Naar de licentie-API gaat
 * nooit inhoud van het plan: geen enkel stuk tekst uit het plan in de url, de headers of de body.
 * Elk verzoek wordt afgebroken: de tests praten nooit met een echte server. Via page.route('**'): ook
 * een verzoek dat de CSP zou blokkeren, telt mee, zodat de test niet op de CSP alleen steunt.
 */

export const TOEGESTANE_HOSTS = [
  'api.binnenzak.be',
  'graph.microsoft.com',
  'login.microsoftonline.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
]
const LICENTIE_HOST = 'api.binnenzak.be'
const EIGEN = new Set(['localhost', '127.0.0.1'])

export async function bewaakNetwerk(page: Page, plantekst: readonly string[] = []) {
  const overtredingen: string[] = []
  const bekijk = (url: URL, headers: Record<string, string>, body: string | null) => {
    if (!url.protocol.startsWith('http') || EIGEN.has(url.hostname)) return false
    if (!TOEGESTANE_HOSTS.includes(url.hostname)) {
      overtredingen.push(`domein buiten de lijst: ${url.host}`)
      return true
    }
    if (url.hostname === LICENTIE_HOST) {
      const inhoud = `${url.href}\n${JSON.stringify(headers)}\n${body ?? ''}`.toLowerCase()
      for (const tekst of plantekst) if (inhoud.includes(tekst.toLowerCase())) overtredingen.push(`plantekst naar de licentie-API (${url.pathname})`)
    }
    return true
  }
  await page.route('**/*', (route) => {
    const r = route.request()
    // Eigen origin gaat door; al het andere wordt (na controle) afgebroken.
    return bekijk(new URL(r.url()), r.headers(), r.postData()) ? route.abort() : route.continue()
  })
  // De CSP breekt een verzoek naar een niet-toegelaten domein af vóór page.route het ziet. De melding
  // in de console telt daarom ook als overtreding (Chromium: "Content Security Policy", WebKit: "Refused to").
  page.on('console', (m) => {
    const t = m.text()
    if (/Content Security Policy|Refused to (connect|load)/i.test(t)) overtredingen.push(`geblokkeerd door de CSP: ${t.slice(0, 200)}`)
  })
  return {
    overtredingen: () => [...overtredingen],
    geenOvertredingen: () => expect(overtredingen).toEqual([]),
  }
}

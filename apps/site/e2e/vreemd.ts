import type { Page } from '@playwright/test'

/*
 * Gedeeld door L3 (live.spec.ts) en de negatieve test in site.spec.ts (#110, derde review).
 * Waarom één functie: de negatieve test moet bewijzen dat precies de bewaking van L3 een
 * verzoek naar een andere host ziet, ook op een foutpagina. Een kopie zou kunnen afwijken.
 *
 * Meldt alleen protocol en host, nooit de volledige URL: die hoort niet in een CI-log.
 */

/**
 * Volgt alle verzoeken van de pagina vanaf nu en geeft een lijst die zich vult terwijl de
 * pagina laadt. Elk verzoek dat niet naar `eigenProtocol//eigenHost` gaat, komt erin (data:
 * niet, dat is geen netwerkverkeer). `eigenProtocol` is alleen voor de negatieve test tegen
 * vite preview (http op localhost); live is het altijd https.
 */
export function volgVreemdeVerzoeken(page: Page, eigenHost: string, eigenProtocol: 'https:' | 'http:' = 'https:'): string[] {
  const vreemd: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol === 'data:') return
    if (u.host !== eigenHost || u.protocol !== eigenProtocol) vreemd.push(`${u.protocol}//${u.host}`)
  })
  return vreemd
}

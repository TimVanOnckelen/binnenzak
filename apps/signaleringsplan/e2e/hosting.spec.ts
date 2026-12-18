import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

/*
 * #179: de app op /signaleringsplan/ met dezelfde security-headers als Gezinsplan, en een echte 404
 * voor een onbekend pad (B-50, geen SPA-fallback). `vite preview` met `appType: 'mpa'` volgt hier
 * de hosting van Bunny; de controle na de deploy (controle-live) doet hetzelfde live.
 */

const { headers } = JSON.parse(readFileSync(new URL('../../../hosting/security-headers.json', import.meta.url), 'utf8')) as {
  headers: Record<string, string>
}

test('/signaleringsplan/ geeft 200 met exact de headers uit hosting/security-headers.json', async ({ request }) => {
  for (const pad of ['/signaleringsplan/', '/signaleringsplan/index.html', '/signaleringsplan/favicon.svg']) {
    const res = await request.get(pad)
    expect(res.status(), pad).toBe(200)
    for (const [naam, waarde] of Object.entries(headers)) expect(res.headers()[naam.toLowerCase()], `${pad} ${naam}`).toBe(waarde)
  }
})

test('de assets van de build verwijzen naar /signaleringsplan/', async ({ request }) => {
  const html = await (await request.get('/signaleringsplan/')).text()
  const bronnen = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1])
  expect(bronnen.length).toBeGreaterThan(0)
  for (const bron of bronnen) expect(bron).toMatch(/^\/signaleringsplan\//)
})

test('een onbekend pad onder /signaleringsplan/ geeft 404, geen fallback naar index.html', async ({ request }) => {
  for (const pad of ['/signaleringsplan/bestaat-niet', '/signaleringsplan/plan/123']) {
    const res = await request.get(pad, { maxRedirects: 0 })
    expect(res.status(), pad).toBe(404)
  }
})

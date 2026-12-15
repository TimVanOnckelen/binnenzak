import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { PAGINAS } from '../delen'
import { volgVreemdeVerzoeken } from './vreemd'

/*
 * E1 tot E8 uit spec website §12.2 (#110). Tegen `vite preview` met de echte headers van de site.
 * axe draait lokaal in de testbrowser; er gaat niets naar een server.
 */

interface Waarneming {
  fouten: string[]
  verzoeken: string[]
}

/** Opent een pagina en verzamelt consolefouten, CSP-schendingen en alle verzoeken. */
async function open(page: Page, pad: string): Promise<Waarneming> {
  const w: Waarneming = { fouten: [], verzoeken: [] }
  page.on('console', (m) => {
    if (m.type() === 'error') w.fouten.push(`console: ${m.text()}`)
  })
  page.on('pageerror', (e) => w.fouten.push(`pageerror: ${e.name}`))
  page.on('request', (r) => w.verzoeken.push(r.url()))
  // Via het DevTools-protocol, dus buiten de CSP van de pagina om: de pagina zelf mag geen script draaien.
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      ;(window as unknown as { __csp: string[] }).__csp ??= []
      ;(window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`)
    })
  })
  const antwoord = await page.goto(pad, { waitUntil: 'load' })
  expect(antwoord?.status(), pad).toBe(200)
  await page.evaluate(() => document.fonts.ready)
  const csp = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
  for (const c of csp) w.fouten.push(`csp: ${c}`)
  return w
}

const axeFouten = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

for (const { bestand, href } of PAGINAS) {
  const pad = bestand === '404.html' ? '/404.html' : href

  test.describe(pad, () => {
    test('E1: status 200, geen consolefouten en geen CSP-schendingen @webkit', async ({ page }) => {
      const w = await open(page, pad)
      expect(w.fouten).toEqual([])
    })

    test('E2: alleen verzoeken naar de eigen origin', async ({ page, baseURL }) => {
      const w = await open(page, pad)
      const eigen = new URL(baseURL as string).origin
      expect(w.verzoeken.length).toBeGreaterThan(0)
      expect(w.verzoeken.filter((u) => new URL(u).origin !== eigen)).toEqual([])
    })

    test('E3: axe zonder fouten, in licht en donker thema', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      await open(page, pad)
      expect(await axeFouten(page)).toEqual([])
      await page.emulateMedia({ colorScheme: 'dark' })
      expect(await axeFouten(page)).toEqual([])
    })

    test('E4: lang, sprongkoppeling, één h1 en geen sprong in de kopniveaus @webkit', async ({ page, browserName }) => {
      await open(page, pad)
      await expect(page.locator('html')).toHaveAttribute('lang', 'nl-BE')
      // Safari zet Tab standaard niet op links (alleen met Option+Tab); Playwright volgt dat.
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
      const sprong = page.getByRole('link', { name: 'Naar de inhoud' })
      await expect(sprong).toBeFocused()
      await expect(sprong).toBeInViewport()
      await page.keyboard.press('Enter')
      await expect(page.locator('main#inhoud')).toBeFocused()
      await expect(page.locator('h1')).toHaveCount(1)
      const niveaus = await page.locator('h1, h2, h3, h4, h5, h6').evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])))
      niveaus.forEach((n, i) => expect(n, `kop ${i + 1}`).toBeLessThanOrEqual((niveaus[i - 1] ?? 0) + 1))
    })

    for (const breedte of [360, 320]) {
      test(`E5: niet horizontaal scrollen op ${breedte} px @webkit`, async ({ page }) => {
        await page.setViewportSize({ width: breedte, height: 740 })
        await open(page, pad)
        const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
        expect(scroll).toBeLessThanOrEqual(client)
      })
    }

    test('E6: niets opgeslagen in de browser', async ({ page, context }) => {
      await open(page, pad)
      expect(await context.cookies()).toEqual([])
      const opslag = await page.evaluate(async () => ({
        cookie: document.cookie,
        local: localStorage.length,
        session: sessionStorage.length,
        idb: (await indexedDB.databases()).length,
        sw: (await navigator.serviceWorker.getRegistrations()).length,
        caches: (await caches.keys()).length,
      }))
      expect(opslag).toEqual({ cookie: '', local: 0, session: 0, idb: 0, sw: 0, caches: 0 })
    })

    test('E7: het lettertype komt van de eigen origin en is geladen', async ({ page, baseURL }) => {
      const w = await open(page, pad)
      const geladen = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')))
      expect(geladen).toContain('Atkinson Hyperlegible Next')
      expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Atkinson Hyperlegible Next/)
      const lettertypes = w.verzoeken.filter((u) => /\.woff2?$/.test(new URL(u).pathname))
      expect(lettertypes.length).toBeGreaterThan(0)
      for (const u of lettertypes) expect(new URL(u).origin).toBe(new URL(baseURL as string).origin)
    })
  })
}

test('de navigatie markeert de huidige pagina met aria-current', async ({ page }) => {
  await open(page, '/privacy.html')
  await expect(page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Privacy' })).toHaveAttribute('aria-current', 'page')
})

test('de CSP van vite preview is die van de site (script-src none)', async ({ request }) => {
  const r = await request.get('/')
  expect(r.headers()['content-security-policy']).toMatch(/script-src 'none'/)
  expect(r.headers()['set-cookie']).toBeUndefined()
})

// Negatieve test voor L3 op het foutpad (#110, derde review): een foutpagina die iets van een
// andere host laadt, moet de bewaking van L3 (volgVreemdeVerzoeken) zien. Het externe verzoek
// wordt afgebroken: er vertrekt niets naar het netwerk. Geen eis op status 200, net als in L3.
test('L3-bewaking: een verzoek naar een andere host op een 404-pagina wordt gezien', async ({ page, baseURL }) => {
  const basis = new URL(baseURL as string)
  await page.route('https://elders.invalid/**', (r) => r.abort())
  await page.route('**/bestaat-niet-negatief.html', (r) =>
    r.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>404</title><img src="https://elders.invalid/logo.png" alt="">' }),
  )
  const vreemd = volgVreemdeVerzoeken(page, basis.host, basis.protocol as 'http:')
  const antwoord = await page.goto('/bestaat-niet-negatief.html', { waitUntil: 'load' })
  expect(antwoord?.status()).toBe(404)
  expect(vreemd).toEqual(['https://elders.invalid'])
})

test('L3-bewaking: onze eigen 404.html doet geen verzoek naar een andere host', async ({ page, baseURL }) => {
  const basis = new URL(baseURL as string)
  const vreemd = volgVreemdeVerzoeken(page, basis.host, basis.protocol as 'http:')
  await page.goto('/404.html', { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  expect(vreemd).toEqual([])
})

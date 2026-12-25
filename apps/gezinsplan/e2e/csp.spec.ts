import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openApp, toonBlad, toonPlan } from './app'
import { laadSecurityHeaders, metaCsp } from '../../../scripts/security-headers.mjs'

/*
 * #2, ADR-0001: de CSP is de technische garantie dat de app niets naar een niet-toegelaten
 * adres stuurt. Deze tests draaien tegen `vite preview` met de headers uit
 * hosting/security-headers.json, dus met dezelfde policy die Bunny stuurt.
 *
 * Testdomeinen gebruiken de gereserveerde TLD .example (RFC 2606): die resolven nooit, dus
 * ook bij een fout in de test vertrekt er niets naar een echte host.
 */

const { headers } = laadSecurityHeaders()

type Violation = { directive: string; blocked: string }
declare global {
  interface Window {
    __violations: Violation[]
    __printRules?: string[]
    __inlineRan?: boolean
  }
}

/** Telt elke request naar *.example die toch de browser zou verlaten. */
async function telExterneRequests(page: Page) {
  const teller = { n: 0 }
  await page.context().route(/^https?:\/\/[^/]*\.example(?:[:/]|$)/, (route) => {
    teller.n++
    return route.abort()
  })
  return teller
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__violations = []
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__violations.push({ directive: e.effectiveDirective || e.violatedDirective, blocked: e.blockedURI })
    })
    // window.print() zou in een echte browser een dialoog openen. We bewaren de @page-regels
    // die op dat moment gelden, zodat de test kan nagaan dat het papierformaat gezet is.
    window.print = () => {
      window.__printRules = [...document.adoptedStyleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText))
    }
  })
})

const violations = (page: Page) => page.evaluate(() => window.__violations)

/**
 * Zet een testplan in localStorage en herlaadt. De afbeelding wordt in de browser gemaakt
 * (canvas) zodat ze een echte, brede PNG-data-URL is, zoals een gebruiker ze zou invoegen.
 */
async function laadTestplan(page: Page) {
  // Zonder plan: een gewone start, geen "Nieuw plan" (dat zou een leeg plan bewaren dat de migratie blokkeert).
  await page.goto('/')
  await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1600
    c.height = 60
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#4ecdc4'
    ctx.fillRect(0, 0, c.width, c.height)
    const img = c.toDataURL('image/png')
    const plan = {
      id: 'e2e',
      familyMember: { id: 'm', name: 'Testkind', photo: img },
      aspects: [
        {
          id: 'a1',
          title: 'School',
          color: '#FF6B6B',
          details: [
            { id: 'd1', content: `<p><strong>Breed beeld:</strong></p><img src="${img}" alt="breed">` },
            {
              id: 'd2',
              content:
                '<table style="min-width: 150px"><colgroup><col style="width: 120px"><col style="min-width: 25px"></colgroup>' +
                '<tbody><tr><th colwidth="120"><p>Dag</p></th><th><p>Vak</p></th></tr><tr><td colwidth="120"><p>Maandag</p></td><td><p>Wiskunde</p></td></tr></tbody></table>',
            },
          ],
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    localStorage.setItem('gezinsplan_autosave', JSON.stringify(plan))
  })
  await page.reload()
  await expect(page.locator('.pv-sheet .pv-card')).toHaveCount(1)
}

test('het antwoord op / bevat alle security-headers uit hosting/security-headers.json', async ({ page }) => {
  const res = await page.goto('/')
  const ontvangen = res!.headers()
  for (const [naam, waarde] of Object.entries(headers)) {
    expect(ontvangen[naam.toLowerCase()], naam).toBe(waarde)
  }
})

test('de app laadt zonder enige CSP-violation (ook geen inline stijlen van CSS-in-JS)', async ({ page }) => {
  await openApp(page)
  await expect(page.getByRole('button', { name: 'Bestand' })).toBeVisible()
  await page.getByRole('button', { name: 'Bestand' }).click()
  page.on('dialog', (d) => d.accept())
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
  await toonPlan(page)
  await page.getByRole('button', { name: 'Stap voor stap' }).click()
  await expect(page.locator('style')).toHaveCount(0)
  expect(await violations(page)).toEqual([])
})

test('acceptatiecriterium: fetch naar een niet-toegelaten domein wordt geblokkeerd en verlaat de browser niet', async ({ page }) => {
  const teller = await telExterneRequests(page)
  await openApp(page)
  const resultaat = await page.evaluate(async () => {
    try {
      await fetch('https://geblokkeerd.example/x', { method: 'POST', body: 'inhoud' })
      return 'gelukt'
    } catch (e) {
      return (e as Error).name
    }
  })
  expect(resultaat).toBe('TypeError')
  await expect.poll(() => violations(page)).toContainEqual({ directive: 'connect-src', blocked: 'https://geblokkeerd.example/x' })
  expect(teller.n).toBe(0)
})

test('ook sendBeacon en WebSocket naar een niet-toegelaten domein worden geblokkeerd', async ({ page }) => {
  const teller = await telExterneRequests(page)
  await openApp(page)
  await page.evaluate(() => {
    navigator.sendBeacon('https://beacon.geblokkeerd.example/b', 'inhoud')
    try {
      new WebSocket('wss://ws.geblokkeerd.example/s')
    } catch {
      // Chrome gooit hier soms al synchroon een fout; de violation telt.
    }
  })
  await expect.poll(async () => (await violations(page)).filter((v) => v.directive === 'connect-src').length).toBeGreaterThanOrEqual(2)
  expect(teller.n).toBe(0)
})

test('een externe afbeelding die via de DOM wordt ingevoegd, wordt geblokkeerd (img-src)', async ({ page }) => {
  const teller = await telExterneRequests(page)
  await openApp(page)
  await page.evaluate(() => {
    const img = document.createElement('img')
    img.src = 'https://geblokkeerd.example/p.png'
    document.body.append(img)
  })
  await expect.poll(() => violations(page)).toContainEqual({ directive: 'img-src', blocked: 'https://geblokkeerd.example/p.png' })
  expect(teller.n).toBe(0)
})

test('een inline script dat via de DOM wordt ingevoegd, draait niet', async ({ page }) => {
  await openApp(page)
  await page.evaluate(() => {
    const s = document.createElement('script')
    s.textContent = 'window.__inlineRan = true'
    document.body.append(s)
  })
  await expect.poll(() => violations(page)).toContainEqual(expect.objectContaining({ directive: 'script-src-elem' }))
  expect(await page.evaluate(() => window.__inlineRan)).toBeUndefined()
})

test('een inline stijl via <style> wordt geblokkeerd (style-src)', async ({ page }) => {
  await openApp(page)
  await page.evaluate(() => {
    const s = document.createElement('style')
    s.textContent = 'body { background: url(https://geblokkeerd.example/bg.png) }'
    document.head.append(s)
  })
  await expect.poll(() => violations(page)).toContainEqual(expect.objectContaining({ directive: 'style-src-elem' }))
})

/**
 * Simuleert een vergeten of gewiste Edge Rule: het document komt zonder CSP-header binnen.
 * Alleen de meta-CSP uit de build (vite.config.ts) blijft dan over.
 */
async function zonderCspHeader(page: Page) {
  await page.route(
    (url) => url.pathname === '/' || url.pathname === '/index.html',
    async (route) => {
      const response = await route.fetch()
      const kopteksten = { ...response.headers() }
      delete kopteksten['content-security-policy']
      await route.fulfill({ response, headers: kopteksten })
    },
  )
}

test('de build bevat de volledige CSP als meta-tag, gelijk aan de header zonder frame-ancestors', async ({ page }) => {
  await openApp(page)
  const metas = await page.locator('meta[http-equiv="Content-Security-Policy"]').evaluateAll((els) => els.map((e) => e.getAttribute('content')))
  expect(metas).toContain(metaCsp(headers['Content-Security-Policy']))
})

test('zonder CSP-header (vergeten Edge Rule) blokkeert de meta-CSP nog altijd fetch en sendBeacon naar een niet-toegelaten domein', async ({ page }) => {
  await zonderCspHeader(page)
  const teller = await telExterneRequests(page)
  const res = await page.goto('/')
  expect(res!.headers()['content-security-policy']).toBeUndefined()
  const resultaat = await page.evaluate(async () => {
    navigator.sendBeacon('https://beacon.geblokkeerd.example/b', 'inhoud')
    try {
      await fetch('https://geblokkeerd.example/x', { method: 'POST', body: 'inhoud' })
      return 'gelukt'
    } catch (e) {
      return (e as Error).name
    }
  })
  expect(resultaat).toBe('TypeError')
  await expect.poll(() => violations(page)).toContainEqual({ directive: 'connect-src', blocked: 'https://geblokkeerd.example/x' })
  await expect.poll(async () => (await violations(page)).filter((v) => v.directive === 'connect-src').length).toBeGreaterThanOrEqual(2)
  expect(teller.n).toBe(0)
})

test('zonder CSP-header draait een ingevoegd inline script nog altijd niet', async ({ page }) => {
  await zonderCspHeader(page)
  await openApp(page)
  await page.evaluate(() => {
    const s = document.createElement('script')
    s.textContent = 'window.__inlineRan = true'
    document.body.append(s)
  })
  await expect.poll(() => violations(page)).toContainEqual(expect.objectContaining({ directive: 'script-src-elem' }))
  expect(await page.evaluate(() => window.__inlineRan)).toBeUndefined()
})

for (const [knop, controle] of [
  ['Exporteren als PNG', (b: Buffer) => expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  [
    'Exporteren als SVG',
    (b: Buffer) => {
      const svg = b.toString('utf8')
      expect(svg.slice(0, 200)).toMatch(/^<svg/)
      // Het lettertype zit ingebed (#14) en er staat geen enkele externe of relatieve url() in
      // het bestand: wie de SVG opent, maakt geen contact met een server (ADR-0001).
      expect(svg).toMatch(/@font-face[^}]*url\(["']?data:font\//)
      expect(svg).not.toMatch(/url\(\s*["']?(?!data:|#)/)
    },
  ],
] as const) {
  test(`${knop} werkt met de CSP aan, ook met een ingebedde afbeelding`, async ({ page }) => {
    const teller = await telExterneRequests(page)
    await laadTestplan(page)
    await page.getByRole('button', { name: 'Bestand' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: knop }).click()
    const pad = await (await download).path()
    const inhoud = readFileSync(pad)
    expect(inhoud.length).toBeGreaterThan(1000)
    controle(inhoud)
    await expect(page.getByText('Exporteren is mislukt.')).toHaveCount(0)
    expect(await violations(page)).toEqual([])
    expect(teller.n).toBe(0)
  })
}

test('afdrukken zet het papierformaat zonder inline <style> en zonder violation', async ({ page }) => {
  await laadTestplan(page)
  await toonBlad(page)
  await page.getByRole('combobox', { name: 'Papierformaat' }).selectOption('A3')
  // Liggend is niet de standaard van de browser, dus de regel moet echt gelden. Chrome schrijft
  // het formaat in kleine letters terug.
  await page.getByRole('combobox', { name: 'Oriëntatie' }).selectOption('landscape')
  await page.getByRole('button', { name: 'Afdrukken' }).click()
  await expect.poll(() => page.evaluate(() => window.__printRules)).toEqual([expect.stringMatching(/@page\s*\{\s*size:\s*a3 landscape;\s*margin:\s*8mm;\s*\}/i)])
  await expect(page.locator('style')).toHaveCount(0)
  expect(await violations(page)).toEqual([])
})

test('een afbeelding in rich text is niet breder dan haar kaart (CSS-regel in plaats van inline stijl)', async ({ page }) => {
  await laadTestplan(page)
  const img = page.locator('.pv-html img[alt="breed"]')
  await expect(img).toBeVisible()
  const [imgBox, kaartBox] = await Promise.all([img.boundingBox(), img.locator('xpath=..').boundingBox()])
  expect(imgBox!.width).toBeLessThanOrEqual(kaartBox!.width + 0.5)
  expect(await img.getAttribute('style')).toBeNull()
})

test('een tabel met kolombreedtes in het plan geeft geen violation, ook niet tijdens bewerken', async ({ page }) => {
  await laadTestplan(page)
  await expect(page.locator('.pv-html table')).toBeVisible()
  // Bewerken: de editor (Tiptap) zet de tabel in de pagina.
  await page.locator('.editor-pane').getByText('Maandag').click()
  await expect(page.locator('.ProseMirror table')).toBeVisible()
  // De breedte blijft behouden als width-attribuut (geen CSS, dus niet geblokkeerd).
  await expect(page.locator('.ProseMirror col').first()).toHaveAttribute('width', '120')
  await expect(page.locator('.pv-html col').first()).toHaveAttribute('width', '120')
  await expect(page.locator('.ProseMirror [style], .pv-html [style]')).toHaveCount(0)
  await page.keyboard.type(' en dinsdag')
  await expect(page.locator('.pv-sheet')).toContainText('en dinsdag')
  expect(await violations(page)).toEqual([])
})

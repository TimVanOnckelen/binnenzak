import { expect, test } from '@playwright/test'
import { axeOvertredingen, bewaakNetwerk, geenHorizontaalScrollen, openLauncher, uuid, zetRecent } from './shell'

// #106 deel 1 en 3, #186 (shell.md §5, §9.4 T1 en T3).

test('de tegels: Gezinsplan en Signaleringsplan zijn links, "binnenkort" is geen link en niet focusbaar', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  const gezinsplan = page.getByRole('link', { name: 'Gezinsplan', exact: true })
  await expect(gezinsplan).toHaveAttribute('href', '/gezinsplan/')
  const signaleringsplan = page.getByRole('link', { name: 'Signaleringsplan', exact: true })
  await expect(signaleringsplan).toHaveAttribute('href', '/signaleringsplan/')
  await expect(signaleringsplan).not.toHaveAttribute('target', /.*/)
  const binnenkort = page.locator('li[data-app="netwerkkaart"]')
  await expect(binnenkort).toContainText('binnenkort')
  await expect(binnenkort.locator('a, button, [tabindex]')).toHaveCount(0)
  // De tegels staan in een lijst, en die lijst wordt als lijst aangekondigd.
  await expect(page.getByRole('list').first().getByRole('listitem')).toHaveCount(3)
  net.geenVerzoekenBuiten()
})

test('tab-volgorde: instellingen, Gezinsplan, Signaleringsplan, recente items; "binnenkort" krijgt nooit de focus', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await zetRecent(page, [{ key: uuid(1), at: '2026-12-15T13:05:00.000Z' }])
  await page.reload()
  await expect(page.locator('.recent-list > li')).toHaveCount(1)
  const stops: string[] = []
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    stops.push(
      await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return 'body'
        if (el.closest('li[data-app="netwerkkaart"]')) return 'BINNENKORT'
        return `${el.tagName.toLowerCase()}:${el.textContent?.trim().slice(0, 40)}`
      }),
    )
  }
  expect(stops.slice(0, 6)).toEqual([
    'button:Instellingen',
    'a:Gezinsplan',
    'a:Signaleringsplan',
    expect.stringMatching(/^a:Gezinsplan, laatst geopend op/),
    'button:Vergeten',
    'button:Lijst wissen',
  ])
  expect(stops).not.toContain('BINNENKORT')
  net.geenVerzoekenBuiten()
})

test('axe: geen fouten op de launcher en in de open instellingen, in licht en donker', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await zetRecent(page, [{ key: uuid(1), at: '2026-12-15T13:05:00.000Z' }])
  await page.reload()
  await expect(page.locator('.recent-list > li')).toHaveCount(1)
  expect(await axeOvertredingen(page)).toEqual([])

  await page.getByRole('button', { name: 'Instellingen' }).click()
  const dialoog = page.getByRole('dialog', { name: 'Instellingen' })
  await expect(dialoog).toBeVisible()
  expect(await axeOvertredingen(page)).toEqual([])

  await dialoog.getByRole('radio', { name: 'Donker' }).check()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await axeOvertredingen(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(dialoog).toBeHidden()
  // De focus keert terug naar de knop die de dialoog opende.
  await expect(page.getByRole('button', { name: 'Instellingen' })).toBeFocused()
  expect(await axeOvertredingen(page)).toEqual([])
  net.geenVerzoekenBuiten()
})

for (const viewport of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
]) {
  test(`${viewport.width}×${viewport.height}: geen horizontaal scrollen, ook niet in de instellingen`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const net = await bewaakNetwerk(page)
    await openLauncher(page)
    await zetRecent(page, [{ key: uuid(1), at: '2026-12-15T13:05:00.000Z' }])
    await page.reload()
    await expect(page.locator('.recent-list > li')).toHaveCount(1)
    await geenHorizontaalScrollen(page)
    await page.getByRole('button', { name: 'Instellingen' }).click()
    await expect(page.getByRole('dialog', { name: 'Instellingen' })).toBeVisible()
    await geenHorizontaalScrollen(page)
    net.geenVerzoekenBuiten()
  })
}

test('een onbekend pad geeft een 404, niet de launcher (geen SPA-fallback, shell.md §1.1)', async ({ page }) => {
  // Via page.request: Chrome breekt een navigatie naar een lege 404 af voor de test het antwoord ziet.
  for (const pad of ['/bestaat-niet', '/gezinsplan/bestaat-niet']) {
    const res = await page.request.get(pad)
    expect(res.status()).toBe(404)
    expect(await res.text()).not.toContain('Je apps')
  }
})

test('de meta-CSP blokkeert een fetch naar buiten, ook zonder de header', async ({ page }) => {
  // De header weghalen: alleen de meta-tag uit de build blijft (shell.md §8, tweede laag).
  await page.route('http://localhost:4176/', async (route) => {
    const res = await route.fetch()
    const headers = { ...res.headers() }
    delete headers['content-security-policy']
    await route.fulfill({ response: res, headers })
  })
  const doc = await page.goto('/')
  expect(doc?.headers()['content-security-policy']).toBeUndefined()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const res = await page.evaluate(async () => {
    const schending = new Promise<string>((resolve) =>
      document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective), { once: true }),
    )
    let mislukt = false
    try {
      await fetch('https://voorbeeld.invalid/x')
    } catch {
      mislukt = true
    }
    return { mislukt, directive: await Promise.race([schending, new Promise<string>((r) => setTimeout(() => r('geen'), 2000))]) }
  })
  // De CSP zelf hield het tegen, niet een DNS-fout: er is een schending van connect-src.
  expect(res).toEqual({ mislukt: true, directive: 'connect-src' })
})

// #107 deel 3 (shell.md §5.2). Waarom geen e2e met een geldige token zonder gezinsplan: de build
// vertrouwt alleen de sleutels in packages/license/jwks.json, en een testsleutel hoort nooit in
// een build (ADR-0005). Dat geval testen session/appStatus.test.ts en App.test.tsx met een token
// uit de testkit. Hier: een vervalste token kan de tegel niet uitzetten, de shell raakt de token
// niet aan, en er is geen enkel verzoek naar buiten (ook niet naar de licentie-API).
test('een vervalste token zonder gezinsplan in apps: de tegel blijft een link, de token blijft onaangeroerd', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const vals = [
    b64({ alg: 'ES256', typ: 'JWT', kid: 'vervalst-1' }),
    b64({ iss: 'https://api.binnenzak.be', sub: 'x', tid: 'y', apps: [], tier: 'tot-25', deviceMode: 'personal', features: [], iat: 1, exp: 2, graceUntil: 3 }),
    Buffer.alloc(64, 1).toString('base64url'),
  ].join('.')
  await page.addInitScript((token) => {
    if (!sessionStorage.getItem('e2e-gezet')) {
      localStorage.setItem('binnenzak_gebruik', 'organisatie')
      localStorage.setItem('binnenzak_license_token', token)
      sessionStorage.setItem('e2e-gezet', '1')
    }
  }, vals)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Je apps' })).toBeVisible()
  // Alleen lezen (B-39): de tegel blijft een link en zegt dat je de app kan openen om te lezen.
  const tegel = page.getByRole('link', { name: /^Gezinsplan/ })
  await expect(tegel).toHaveAttribute('href', '/gezinsplan/')
  await expect(tegel).toContainText('Alleen lezen: openen om te lezen en te exporteren')
  await expect(page.getByText('Niet in het abonnement van je organisatie')).toHaveCount(0)
  // Organisatie zonder geldige token (B-39): één melding in de kop, zonder ID of tier.
  await expect(page.locator('.shell-licentie')).toHaveCount(1)
  await expect(page.locator('main')).not.toContainText('tot-25')
  expect(await page.evaluate(() => localStorage.getItem('binnenzak_license_token'))).toBe(vals)
  expect(await axeOvertredingen(page)).toEqual([])
  net.geenVerzoekenBuiten()
})

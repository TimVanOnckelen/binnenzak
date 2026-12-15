import { expect, test } from '@playwright/test'
import { axeOvertredingen, bewaakNetwerk, geenHorizontaalScrollen, openLauncher, uuid, zetRecent } from './shell'

// #106 deel 1 en 3 (shell.md §5, §9.4 T1 en T3).

test('de tegels: Gezinsplan is een link, "binnenkort" is geen link en niet focusbaar', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  const gezinsplan = page.getByRole('link', { name: 'Gezinsplan', exact: true })
  await expect(gezinsplan).toHaveAttribute('href', '/gezinsplan/')
  const binnenkort = page.locator('li[data-app="netwerkkaart"]')
  await expect(binnenkort).toContainText('binnenkort')
  await expect(binnenkort.locator('a, button, [tabindex]')).toHaveCount(0)
  // De tegels staan in een lijst, en die lijst wordt als lijst aangekondigd.
  await expect(page.getByRole('list').first().getByRole('listitem')).toHaveCount(2)
  net.geenVerzoekenBuiten()
})

test('tab-volgorde: instellingen, Gezinsplan, recente items; "binnenkort" krijgt nooit de focus', async ({ page }) => {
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
  expect(stops.slice(0, 5)).toEqual([
    'button:Instellingen',
    'a:Gezinsplan',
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

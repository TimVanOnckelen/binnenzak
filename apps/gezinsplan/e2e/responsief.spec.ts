import { expect, test, type Page } from '@playwright/test'
import { openApp, toonBlad, toonPlan } from './app'

/*
 * #16, B-06: responsief en touch. Draait in Chrome met device-emulatie (CI draait alleen Chrome,
 * ADR-0010): de schermmaat, touch en een mobiele user agent van een Android-smartphone en een
 * iPad. Dat is geen echte Safari; een test op een echte iPad en Android-toestel blijft nodig
 * (zie de PR). Alleen fictieve gegevens.
 */

const telefoon = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }
const ipad = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }

async function laadVoorbeeld(page: Page) {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).tap()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).tap()
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

/** Zichtbare bedienbare elementen die kleiner zijn dan 44x44 px. */
const tePetiteDoelen = (page: Page) =>
  page.evaluate(() => {
    const sel = 'button, a[href], select, input:not([type=hidden]), [role=button], [role=tab], [role=menuitem], summary'
    const klein: string[] = []
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      const r = el.getBoundingClientRect()
      const st = getComputedStyle(el)
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || el.closest('[hidden]')) return
      // Inline links in een lopende tekst zijn vrijgesteld (WCAG 2.5.8); een veld in een label ook niet.
      // De verplaatsknoppen in de kaart blijven op een smartphone 24 px: de verkleinde mindmap is te klein voor 44 (spec mindmap-bewerken.md §7.2, WCAG 2.5.8).
      if (el.classList.contains('pv-btn')) return
      if (r.width < 43.5 || r.height < 43.5) klein.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`)
    })
    return klein
  })

test.describe('Android-smartphone, 360 px', () => {
  test.use(telefoon)

  test('geen horizontale scroll buiten de mindmap', async ({ page }) => {
    await laadVoorbeeld(page)
    const breedte = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))
    expect(breedte.scroll).toBeLessThanOrEqual(breedte.venster)
  })

  test('alle tikdoelen zijn minstens 44 x 44 px', async ({ page }) => {
    await laadVoorbeeld(page)
    // Het blad (Bekijken), daarna het plan (Schrijven).
    expect(await tePetiteDoelen(page)).toEqual([])
    await toonPlan(page)
    // De overzichtsweergave in leesmodus.
    expect(await tePetiteDoelen(page)).toEqual([])
    // Alles bewerken, met een geopend menu.
    await page.getByRole('button', { name: 'Alles bewerken' }).tap()
    expect(await tePetiteDoelen(page)).toEqual([])
    await page.getByRole('button', { name: 'Bestand' }).tap()
    expect(await tePetiteDoelen(page)).toEqual([])
  })

  test('de weergavegroep (#158) slaat om zonder paginabrede scroll, met tikdoelen van minstens 44 x 44 px', async ({ page }) => {
    await laadVoorbeeld(page)
    const groep = page.getByRole('group', { name: 'Toon het plan als' })
    // Met alleen de mindmap in het register is de groep verborgen (spec weergaven.md §7); ze verschijnt vanaf #159.
    test.skip((await groep.count()) === 0, 'De weergavegroep is pas zichtbaar vanaf #159 (tweede weergave in het register).')
    await expect(groep).toBeVisible()
    for (const knop of await groep.getByRole('button').all()) {
      const r = (await knop.boundingBox())!
      expect(r.width).toBeGreaterThanOrEqual(43.5)
      expect(r.height).toBeGreaterThanOrEqual(43.5)
      await knop.tap()
      await expect(knop).toHaveAttribute('aria-pressed', 'true')
      const breedte = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))
      expect(breedte.scroll).toBeLessThanOrEqual(breedte.venster)
    }
    expect(await tePetiteDoelen(page)).toEqual([])
  })

  test('toont standaard een leesweergave en bewerkt per domein', async ({ page }) => {
    await laadVoorbeeld(page)
    await toonPlan(page)
    await expect(page.locator('.read-section').first()).toBeVisible()
    await expect(page.locator('.domain-title')).toHaveCount(0)
    await page.locator('.read-section').first().getByRole('button', { name: /bewerken/i }).tap()
    await expect(page.locator('.read-editing')).toHaveCount(1)
    await expect(page.locator('.domain-title').first()).toBeVisible()
    await page.getByRole('button', { name: /Klaar met bewerken/ }).tap()
    await expect(page.locator('.domain-title')).toHaveCount(0)
  })

  test('de teksteditor is bruikbaar en blijft binnen het scherm', async ({ page }) => {
    await laadVoorbeeld(page)
    await toonPlan(page)
    await page.getByRole('button', { name: 'Alles bewerken' }).tap()
    await page.locator('.rt-view').first().tap()
    const editor = page.locator('.ProseMirror').first()
    await expect(editor).toBeFocused()
    await page.keyboard.type(' extra')
    await expect(editor).toContainText('extra')
    const breedte = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    expect(breedte).toBe(true)
  })

  test('de mindmap zoomt met de knoppen en scrollt binnen het venster', async ({ page }) => {
    await laadVoorbeeld(page)
    const vp = page.locator('.pv-viewport')
    const sheet = page.locator('.pv-sheet')
    const voor = (await sheet.boundingBox())!.width
    await page.getByRole('button', { name: 'Inzoomen' }).tap()
    await page.getByRole('button', { name: 'Inzoomen' }).tap()
    const na = (await sheet.boundingBox())!.width
    expect(na).toBeGreaterThan(voor * 1.4)
    expect(await vp.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true)
    // De pagina zelf scrolt niet horizontaal.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Hele mindmap tonen' }).tap()
    expect(Math.abs((await sheet.boundingBox())!.width - voor)).toBeLessThan(2)
  })

  test('knijpen met twee vingers zoomt de mindmap in', async ({ page }) => {
    await laadVoorbeeld(page)
    const sheet = page.locator('.pv-sheet')
    const voor = (await sheet.boundingBox())!.width
    const cdp = await page.context().newCDPSession(page)
    await page.locator('.pv-viewport').scrollIntoViewIfNeeded()
    const r = (await page.locator('.pv-viewport').boundingBox())!
    const cx = r.x + r.width / 2
    const cy = r.y + r.height / 2
    const punt = (dx: number, id: number) => ({ x: cx + dx, y: cy, id })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [punt(-20, 1), punt(20, 2)] })
    for (const d of [40, 60, 80, 100]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [punt(-d, 1), punt(d, 2)] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => (await sheet.boundingBox())!.width).toBeGreaterThan(voor * 1.5)
  })

  test('tikken op een kaart gaat naar het domein', async ({ page }) => {
    await laadVoorbeeld(page)
    await page.locator('.pv-card:not(.pv-sub)').first().tap()
    await expect(page.locator('.pv-editing, .pv-active, .domain.flash, .read-section').filter({ visible: true }).first()).toBeVisible()
  })
})

test.describe('iPad', () => {
  test.use(ipad)

  test('toont de volledige editor onder Schrijven en de mindmap onder Bekijken, zonder horizontale scroll (B-72)', async ({ page }) => {
    await laadVoorbeeld(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(await tePetiteDoelen(page)).toEqual([])
    await toonPlan(page)
    await expect(page.locator('.domain-title').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(await tePetiteDoelen(page)).toEqual([])
  })
})

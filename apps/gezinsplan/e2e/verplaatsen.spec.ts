import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openApp } from './app'

/*
 * #131: bubbles verplaatsen (slepen, toetsenbord, verplaatsknoppen, Automatisch schikken).
 * Alleen fictieve gegevens (het voorbeeldplan). axe draait lokaal in de testbrowser.
 */

async function laadVoorbeeld(page: Page) {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

const overtredingen = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .include('.preview-pane')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

const kaart = (page: Page) => page.locator('.pv-card:not(.pv-sub)').first()

test.describe('Chrome op een computer', () => {
  // Muis, hover en slepen aan de greep: de bediening van een computer. Op de iPad- en iPhone-projecten
  // (#31, isMobile) is die bediening er bewust niet (B-54: geen slepen op smartphone, touch heeft
  // een eigen pad); dat pad testen afdruk-touch.spec.ts en het WebKit-blok hieronder.
  test.skip(({ isMobile }) => isMobile, 'Computerbediening; touch staat in afdruk-touch.spec.ts.')

  test('een bubble slepen verplaatst haar, Escape zet haar terug en Ctrl+Z maakt het ongedaan', async ({ page }) => {
    await laadVoorbeeld(page)
    const k = kaart(page)
    const voor = (await k.boundingBox())!
    await page.mouse.move(voor.x + 40, voor.y + 20)
    await page.mouse.down()
    await page.mouse.move(voor.x + 140, voor.y + 90, { steps: 6 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    const naEscape = (await k.boundingBox())!
    expect(Math.abs(naEscape.x - voor.x)).toBeLessThan(3) // een paar pixels: scrollbalken en afronding van de schaal

    await page.mouse.move(voor.x + 40, voor.y + 20)
    await page.mouse.down()
    await page.mouse.move(voor.x + 140, voor.y + 90, { steps: 6 })
    await page.mouse.up()
    const na = (await k.boundingBox())!
    expect(Math.abs(na.x - voor.x) + Math.abs(na.y - voor.y)).toBeGreaterThan(40)
    await expect(page.getByRole('status').filter({ hasText: 'verplaatst' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Automatisch schikken' })).toBeEnabled()

    await page.keyboard.press('Control+z')
    await expect(page.getByRole('button', { name: 'Automatisch schikken' })).toBeDisabled()
  })

  test('pijltjes en verplaatsknoppen verplaatsen, Automatisch schikken zet alles terug', async ({ page }) => {
    await laadVoorbeeld(page)
    const k = kaart(page)
    await k.focus()
    // Ten opzichte van de naamkaart: de pagina mag scrollen (2.4.11) en het blad mag een andere schaal krijgen.
    const rel = async () => {
      const [a, c] = [(await k.boundingBox())!, (await page.locator('.pv-center').boundingBox())!]
      return { x: (a.x - c.x) / c.width, y: (a.y - c.y) / c.width }
    }
    const voor = await rel()
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
    const na = await rel()
    expect(na.x).toBeGreaterThan(voor.x + 0.05)

    await k.getByRole('button', { name: /^Verplaatsen van/ }).click()
    const knop = k.getByRole('button', { name: 'Omlaag verplaatsen' })
    const b = (await knop.boundingBox())!
    expect(b.width).toBeGreaterThanOrEqual(24)
    expect(b.height).toBeGreaterThanOrEqual(24)
    await knop.click()
    await expect(page.getByRole('status').filter({ hasText: 'verplaatst' })).toBeVisible()

    await page.getByRole('button', { name: 'Automatisch schikken' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'opnieuw geschikt' })).toBeVisible()
    const terug = await rel()
    expect(Math.abs(terug.x - voor.x)).toBeLessThan(0.02)
    expect(Math.abs(terug.y - voor.y)).toBeLessThan(0.02)
    await page.keyboard.press('Control+z')
    await expect(page.getByRole('button', { name: 'Automatisch schikken' })).toBeEnabled()
  })

  test('de bediening staat in de kop van elke kaart: binnen die kaart, niet over een andere en niet over de titel', async ({ page }) => {
    await laadVoorbeeld(page)
    await page.locator('.domain-title').first().fill('Wonen en dagelijkse zorg')
    await expect(page.locator('.pv-card:not(.pv-sub) .pv-title').first()).toHaveText('Wonen en dagelijkse zorg')
    type Box = { x: number; y: number; width: number; height: number }
    const raakt = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    const binnen = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1
    const controle = async () => {
      // Geen hover en geen focus: de kaarten zijn niet actief, dus de bediening heeft haar kaartschaal.
      await page.mouse.move(0, 0)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      const kaarten = page.locator('.pv-card')
      const n = await kaarten.count()
      expect(n).toBeGreaterThan(4)
      const boxes: Box[] = []
      for (let i = 0; i < n; i++) boxes.push((await kaarten.nth(i).boundingBox())!)
      for (let i = 0; i < n; i++) {
        const k = kaarten.nth(i)
        const titel = (await k.locator('.pv-title').boundingBox())!
        const knoppen = [(await k.locator('.pv-grip').boundingBox())!, (await k.locator('.pv-menubtn').boundingBox())!]
        for (const doel of knoppen) {
          expect(binnen(doel, boxes[i])).toBe(true)
          expect(raakt(doel, titel)).toBe(false)
          boxes.forEach((andere, j) => j !== i && expect(raakt(doel, andere)).toBe(false))
        }
        expect(raakt(knoppen[0], knoppen[1])).toBe(false)
      }
    }
    await controle() // standaardinpassing
    await page.setViewportSize({ width: 1000, height: 600 })
    await controle() // sterker uitgezoomd
    await page.getByRole('button', { name: 'Inzoomen' }).click()
    await controle()
  })

  test('bij focus of hover wordt de bediening van die ene kaart minstens 24 px (2.5.8)', async ({ page }) => {
    await laadVoorbeeld(page)
    const k = kaart(page)
    await k.focus()
    for (const doel of [k.locator('.pv-grip'), k.locator('.pv-menubtn')]) {
      const b = (await doel.boundingBox())!
      expect(b.width).toBeGreaterThanOrEqual(23.5)
      expect(b.height).toBeGreaterThanOrEqual(23.5)
    }
    // Een andere kaart blijft klein.
    const andere = (await page.locator('.pv-card:not(.pv-sub)').nth(1).locator('.pv-menubtn').boundingBox())!
    expect(andere.width).toBeLessThan(24)
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    const kb = (await page.locator('.pv-card:not(.pv-sub)').nth(1).boundingBox())!
    await page.mouse.move(kb.x + kb.width / 2, kb.y + 4)
    const gehoverd = (await page.locator('.pv-card:not(.pv-sub)').nth(1).locator('.pv-menubtn').boundingBox())!
    expect(gehoverd.width).toBeGreaterThanOrEqual(23.5)
  })

  test('bij het exporteren is er geen bediening', async ({ page }) => {
    await laadVoorbeeld(page)
    const zichtbaar = await page.evaluate(() => {
      const sheet = document.querySelector('.pv-sheet')!
      sheet.classList.add('pv-exporting')
      const r = [...document.querySelectorAll('.pv-grip, .pv-chrome')].map((e) => getComputedStyle(e).display)
      sheet.classList.remove('pv-exporting')
      return r
    })
    expect(zichtbaar.length).toBeGreaterThan(0)
    expect(zichtbaar.every((d) => d === 'none')).toBe(true)
  })

  test('na het loslaten verspringt het blad niet: de schaal blijft staan tot je opnieuw inpast', async ({ page }) => {
    await laadVoorbeeld(page)
    const k = kaart(page)
    const voor = (await k.boundingBox())!
    // Ver buiten het blad slepen: het blad groeit, maar de kaart mag niet van grootte veranderen.
    await page.mouse.move(voor.x + 40, voor.y + 20)
    await page.mouse.down()
    await page.mouse.move(voor.x + 220, voor.y + 20, { steps: 8 })
    await page.mouse.up()
    await expect(page.getByRole('status').filter({ hasText: 'verplaatst' })).toBeVisible()
    const na = (await k.boundingBox())!
    expect(Math.abs(na.width - voor.width)).toBeLessThan(1)
    await page.getByRole('button', { name: 'Hele mindmap tonen' }).click()
    await expect(page.getByRole('button', { name: 'Hele mindmap tonen' })).toHaveAttribute('aria-disabled', 'true')
  })

  test('de focusring van een kaart is de focuskleur, en even dik bij elke schaal', async ({ page }) => {
    await laadVoorbeeld(page)
    const k = kaart(page)
    await k.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const ring = await k.evaluate((el) => {
      const cs = getComputedStyle(el)
      const probe = document.createElement('i')
      probe.style.color = 'var(--focus)'
      document.body.append(probe)
      const focus = getComputedStyle(probe).color
      probe.remove()
      return { kleur: cs.outlineColor, focus, dikte: parseFloat(cs.outlineWidth), schaal: el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth }
    })
    expect(ring.kleur).toBe(ring.focus)
    expect(ring.dikte * ring.schaal).toBeGreaterThan(2.5) // op het scherm ruim 3 px, niet meekrimpend met de zoom
  })

  for (const thema of ['light', 'dark'] as const) {
    test(`axe: geen overtredingen met een open verplaatsmenu en gefocuste kaart (${thema})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: thema })
      await laadVoorbeeld(page)
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), thema)
      expect(await overtredingen(page)).toEqual([])
      const k = kaart(page)
      await k.focus()
      await k.getByRole('button', { name: /^Verplaatsen van/ }).click()
      expect(await overtredingen(page)).toEqual([])
    })
  }
})

test.describe('WebKit met touch-emulatie', () => {
  test.skip(({ browserName }) => browserName !== 'webkit', 'Alleen in het WebKit-project (PLAYWRIGHT_WEBKIT=1).')
  test.use({ hasTouch: true })

  test('een bubble verplaatsen via de greep laat de pagina niet meescrollen', async ({ page }) => {
    await laadVoorbeeld(page)
    const grip = kaart(page).locator('.pv-grip')
    // De greep zet het scrollen en zoomen van de browser uit; zonder dat scrolt de pagina mee.
    expect(await grip.evaluate((el) => getComputedStyle(el).touchAction)).toBe('none')
    const scrollVoor = await page.evaluate(() => [window.scrollX, window.scrollY, ...[...document.querySelectorAll('.pv-viewport')].map((v) => v.scrollTop)])
    const voor = (await kaart(page).boundingBox())!
    const g = (await grip.boundingBox())!
    const x = g.x + g.width / 2
    const y = g.y + g.height / 2
    const raak = (type: string, dx: number, dy: number) =>
      grip.dispatchEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x + dx, clientY: y + dy, bubbles: true })
    await raak('pointerdown', 0, 0)
    await raak('pointermove', 30, 20)
    await raak('pointermove', 90, 60)
    await raak('pointerup', 90, 60)
    const na = (await kaart(page).boundingBox())!
    expect(Math.abs(na.x - voor.x) + Math.abs(na.y - voor.y)).toBeGreaterThan(20)
    const scrollNa = await page.evaluate(() => [window.scrollX, window.scrollY, ...[...document.querySelectorAll('.pv-viewport')].map((v) => v.scrollTop)])
    expect(scrollNa).toEqual(scrollVoor)
  })
})

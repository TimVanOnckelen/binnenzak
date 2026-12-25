import AxeBuilder from '@axe-core/playwright'
import { writeFileSync } from 'node:fs'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { openApp, toonBlad } from './app'
import { zonderFsa } from './fsa'

/*
 * #159: de weergaven Boom en Tabel (docs/specs/weergaven.md §4 en §6.1). axe draait lokaal in de
 * testbrowser; er gaat niets naar een server. Alleen het fictieve voorbeeldplan.
 */

const telefoon = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }

async function laadVoorbeeld(page: Page) {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

const kies = async (page: Page, weergave: 'Boom' | 'Tabel' | 'Kaarten' | 'Levenswiel') => {
  await page.getByRole('group', { name: 'Toon het plan als' }).getByRole('button', { name: weergave, exact: true }).click()
  await expect(page.locator({ Boom: '.boom', Tabel: '.tabel', Kaarten: '.kaarten', Levenswiel: '.wiel-svg' }[weergave])).toBeVisible()
}

const axeOvertredingen = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

const paginaBreedte = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))

for (const weergave of ['Boom', 'Tabel', 'Kaarten', 'Levenswiel'] as const) {
  test.describe(`${weergave} op desktop`, () => {
    for (const kleur of ['light', 'dark'] as const) {
      test(`axe: geen overtredingen in het ${kleur === 'light' ? 'lichte' : 'donkere'} thema`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: kleur })
        await laadVoorbeeld(page)
        await kies(page, weergave)
        expect(await axeOvertredingen(page)).toEqual([])
      })
    }
  })

  test.describe(`${weergave} op een smartphone, 360 px`, () => {
    test.use(telefoon)

    test('geen horizontale scrollbalk op de pagina', async ({ page }) => {
      await laadVoorbeeld(page)
      await kies(page, weergave)
      const b = await paginaBreedte(page)
      expect(b.scroll).toBeLessThanOrEqual(b.venster)
    })

    test('axe: geen overtredingen in licht en donker', async ({ page }) => {
      await laadVoorbeeld(page)
      await kies(page, weergave)
      expect(await axeOvertredingen(page)).toEqual([])
      await page.emulateMedia({ colorScheme: 'dark' })
      expect(await axeOvertredingen(page)).toEqual([])
    })
  })
}

test('de weergavegroep toont Mindmap, Boom, Tabel, Kaarten en Levenswiel', async ({ page }) => {
  await laadVoorbeeld(page)
  const groep = page.getByRole('group', { name: 'Toon het plan als' })
  for (const naam of ['Mindmap', 'Boom', 'Tabel', 'Kaarten', 'Levenswiel']) await expect(groep.getByRole('button', { name: naam, exact: true })).toBeVisible()
})

test.describe('Levenswiel: tekstalternatief', () => {
  test('op 360 px staan nummers in het wiel en de lijst altijd zichtbaar', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await laadVoorbeeld(page)
    await kies(page, 'Levenswiel')
    await expect(page.locator('.wiel-alt')).toBeVisible()
    await expect(page.locator('button[aria-expanded]', { hasText: 'Levenswiel als tekst' })).toHaveCount(0)
  })

  test('op een breed scherm heeft de knop een vaste naam met aria-expanded', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 860 })
    await laadVoorbeeld(page)
    await kies(page, 'Levenswiel')
    const knop = page.getByRole('button', { name: 'Levenswiel als tekst', exact: true })
    if (await knop.count()) {
      const voor = await knop.getAttribute('aria-expanded')
      await knop.click()
      expect(await knop.getAttribute('aria-expanded')).not.toBe(voor)
      await expect(knop).toHaveText('Levenswiel als tekst')
    } else {
      await expect(page.locator('.wiel-alt')).toBeVisible()
    }
  })
})

test.describe('Tabel: scrollvlak op 360 px', () => {
  test.use(telefoon)

  test('het scrollvlak is met Tab te bereiken en scrolt zelf horizontaal', async ({ page }) => {
    await laadVoorbeeld(page)
    await kies(page, 'Tabel')
    const vlak = page.getByRole('region', { name: /Overzicht van het plan van/ })
    await expect(vlak).toHaveAttribute('tabindex', '0')
    expect(await vlak.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    // Met alleen het toetsenbord bereikbaar: Tab vanaf het begin van de pagina komt bij het vlak.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    for (let i = 0; i < 60 && !(await vlak.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(vlak).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => vlak.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    const b = await paginaBreedte(page)
    expect(b.scroll).toBeLessThanOrEqual(b.venster)
  })
})

/*
 * Een verzonnen plan met `hoofd` onderdelen van elk `subs` subonderdelen, als .binnenzak-bestand
 * (zelfde envelop als packages/core/fixtures/geldig/plan-v4.binnenzak), geopend via de bestandskiezer.
 */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
async function openPlan(page: Page, info: TestInfo, hoofd: number, subs: number) {
  let n = 1000
  const kleuren = ['#FF6B6B', '#45B7D1', '#4ECDC4', '#F7B731', '#A55EEA', '#26A69A']
  const aspect = (titel: string, kleur: string, kinderen: unknown[] = []) => ({
    id: uuid(n++),
    title: titel,
    color: kleur,
    details: [{ id: uuid(n++), content: '<p><strong>Doel:</strong> iets</p>' }],
    ...(kinderen.length ? { subAspects: kinderen } : {}),
  })
  const aspects = Array.from({ length: hoofd }, (_, i) =>
    aspect(`Onderdeel ${i + 1}`, kleuren[i % 6], Array.from({ length: subs }, (_, j) => aspect(`Sub ${i + 1}.${j + 1}`, kleuren[(i + j) % 6]))),
  )
  const envelop = {
    formatVersion: 1, app: 'gezinsplan', schemaVersion: 4, kind: 'document', id: uuid(1),
    createdAt: '2026-12-14T10:00:00.000Z', updatedAt: '2026-12-14T11:30:00.000Z',
    lock: null, history: [], comments: [], encryption: null,
    payload: { familyMember: { id: uuid(2), name: 'Sam' }, aspects },
  }
  const pad = info.outputPath(`plan-${hoofd}x${subs}.binnenzak`)
  writeFileSync(pad, JSON.stringify(envelop))
  await zonderFsa(page)
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  await (await kiezer).setFiles(pad)
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

test.describe('Boom: scrollvlak boven 960 px', () => {
  test.use({ viewport: { width: 1280, height: 420 } })

  test('is een benoemde region die met Tab bereikbaar is en met de pijltjes scrolt', async ({ page }, info) => {
    await openPlan(page, info, 6, 3)
    await kies(page, 'Boom')
    const vlak = page.getByRole('region', { name: /Scrolbaar gebied met de boom van het plan van Sam/ })
    await expect(vlak).toHaveAttribute('tabindex', '0')
    expect(await vlak.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    for (let i = 0; i < 150 && !(await vlak.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(vlak).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => vlak.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  })

  test('axe: geen overtredingen met de focusbare region', async ({ page }, info) => {
    await openPlan(page, info, 6, 3)
    await kies(page, 'Boom')
    expect(await axeOvertredingen(page)).toEqual([])
  })
})

test.describe('Boom: tablet, 768 px', () => {
  test.use({ viewport: { width: 768, height: 1024 } })

  for (const hoofd of [3, 4, 6]) {
    test(`${hoofd} onderdelen: geen horizontale scroll en geen doos smaller dan 150 px`, async ({ page }, info) => {
      await openPlan(page, info, hoofd, 3)
      await kies(page, 'Boom')
      const b = await paginaBreedte(page)
      expect(b.scroll).toBeLessThanOrEqual(b.venster)
      const breedtes = await page.locator('.boom-hoofd > .boom-knoop > .boom-doos').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))
      expect(breedtes).toHaveLength(hoofd)
      for (const w of breedtes) expect(w).toBeGreaterThanOrEqual(150)
      // Elke rail blijft verbonden met de stam: een enkele rij kolommen of een verticale boom, nooit een tweede rij.
      const tops = await page.locator('.boom-hoofd > .boom-knoop > .boom-doos').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
      const naastElkaar = new Set(tops).size === 1
      const onder = tops.every((t, i) => i === 0 || t > tops[i - 1])
      expect(naastElkaar || onder).toBe(true)
      expect(await axeOvertredingen(page)).toEqual([])
    })
  }

  test('het voorbeeldplan past ook zonder horizontale scroll', async ({ page }) => {
    await laadVoorbeeld(page)
    await kies(page, 'Boom')
    const b = await paginaBreedte(page)
    expect(b.scroll).toBeLessThanOrEqual(b.venster)
    for (const w of await page.locator('.boom-doos').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))) expect(w).toBeGreaterThanOrEqual(150)
  })
})

test.describe('Boom: afdrukmaat in een echte browser', () => {
  const mm = (px: number) => (px * 25.4) / 96

  /*
   * De afdruk van deze weergaven komt pas met #161: nu verbergt `@media print` de hele app. Daarom
   * zetten we een kopie van de boom in een eigen houder van precies 210 mm en meten we die met de
   * afdrukstijl aan. De kopie houdt de eigenschappen (in mm) van de echte boom; de verticale schermstand
   * (`boom-vertikaal`) valt eraf, want die geldt alleen op scherm.
   */
  test('6 onderdelen met elk 3 subonderdelen passen op een staand A4 (hoogte hoogstens 297 mm)', async ({ page }, info) => {
    await openPlan(page, info, 6, 3)
    await kies(page, 'Boom')
    await page.evaluate(() => {
      const kopie = document.querySelector('.boom')!.cloneNode(true) as HTMLElement
      kopie.classList.remove('boom-vertikaal')
      const houder = document.createElement('div')
      houder.id = 'a4-houder'
      houder.style.cssText = 'width: 210mm; position: absolute; top: 0; left: 0;'
      houder.append(kopie)
      document.body.append(houder)
    })
    await page.emulateMedia({ media: 'print' })
    const houder = await page.locator('#a4-houder').boundingBox()
    const boom = await page.locator('#a4-houder .boom').boundingBox()
    expect(houder).not.toBeNull()
    expect(boom).not.toBeNull()
    expect(mm(houder!.width)).toBeCloseTo(210, 0)
    expect(mm(boom!.width)).toBeLessThanOrEqual(210.1)
    expect(mm(boom!.height)).toBeLessThanOrEqual(297)
    // Op papier altijd de horizontale boom: 6 hoofdonderdelen op één rij.
    const tops = await page.locator('#a4-houder .boom-hoofd > .boom-knoop > .boom-doos').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
    expect(tops).toHaveLength(6)
    expect(new Set(tops).size).toBe(1)
    expect(await page.locator('#a4-houder .boom-doos').count()).toBe(24)
  })
})

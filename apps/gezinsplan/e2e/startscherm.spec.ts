import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { toonBlad } from './app'

/*
 * #104: het startscherm en het voorbeeldplan. Draait op Chromium (Chrome) en, als WebKit
 * beschikbaar is, ook op WebKit (zie playwright.config.ts). Alleen fictieve gegevens.
 */

const telefoon = { viewport: { width: 360, height: 740 } }
const tablet = { viewport: { width: 768, height: 1024 } }
const breed = { viewport: { width: 1280, height: 800 } }

const start = (page: Page) => page.locator('main.start')
const keuze = (page: Page, naam: string) => start(page).getByRole('button', { name: naam })

const axeOvertredingen = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

/** Geen horizontale scroll, en elke knop minstens 24 x 24 px (WCAG 2.5.8). */
async function pastOpHetScherm(page: Page) {
  const maten = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))
  expect(maten.scroll).toBeLessThanOrEqual(maten.venster)
  const klein = await page.locator('main.start button').evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 24 || r.height < 24).length,
  )
  expect(klein).toBe(0)
  await expect(keuze(page, 'Nieuw plan')).toBeInViewport()
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
})

test('zonder plan toont de app het startscherm met keuzes en de drie regels', async ({ page }) => {
  await page.goto('/')
  await expect(start(page)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wat in je binnenzak zit, is van jou.')
  await expect(page.getByRole('heading', { level: 2, name: 'Waar wil je mee beginnen?' })).toBeVisible()
  await expect(keuze(page, 'Nieuw plan')).toBeVisible()
  await expect(keuze(page, 'Plan openen (bestand)')).toBeVisible()
  await expect(keuze(page, 'Voorbeeld bekijken')).toBeVisible()
  await expect(keuze(page, 'Verder met je laatste plan')).toHaveCount(0)
  await expect(start(page).locator('.storage-badge')).toContainText('Op dit toestel')
  await expect(start(page)).toContainText('Niets gaat naar binnenzak. Bewaar je plan ook als bestand.')
})

test('het linkerpaneel heeft de achtergrond van --merk en toont de h1', async ({ page }) => {
  await page.goto('/')
  const paneel = start(page).locator('.start-panel')
  await expect(paneel.getByRole('heading', { level: 1, name: 'Wat in je binnenzak zit, is van jou.' })).toBeVisible()
  // Vergelijk met de berekende kleur van het token zelf, in beide thema's.
  for (const thema of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), thema)
    const { achtergrond, merk } = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--merk)'
      document.body.append(probe)
      const merk = getComputedStyle(probe).backgroundColor
      probe.remove()
      return { achtergrond: getComputedStyle(document.querySelector('.start-panel')!).backgroundColor, merk }
    })
    expect(achtergrond).toBe(merk)
  }
})

test('op het startscherm staan geen bewerkknoppen in de kop, wel het menu Bestand', async ({ page }) => {
  await page.goto('/')
  await expect(start(page)).toBeVisible()
  const kop = page.getByRole('banner')
  await expect(kop.getByRole('button', { name: 'Bestand', exact: true })).toBeVisible()
  await expect(kop.getByRole('group', { name: 'Wat je ziet' })).toHaveCount(0)
  await expect(kop.getByRole('button', { name: /Ongedaan maken/ })).toHaveCount(0)
  await expect(kop.getByRole('button', { name: /Opnieuw/ })).toHaveCount(0)
  await expect(kop.getByRole('button', { name: /Opmerkingen/i })).toHaveCount(0)
  await expect(kop.getByRole('button', { name: 'Afdrukken' })).toHaveCount(0)
  await keuze(page, 'Nieuw plan').click()
  await expect(kop.getByRole('group', { name: 'Wat je ziet' })).toBeVisible()
  await expect(kop.getByRole('button', { name: 'Afdrukken' })).toBeVisible()
})

test('de titel van de keuzes toont geen kader bij :focus zonder toetsenbord', async ({ page }) => {
  await page.goto('/')
  const titel = start(page).locator('h2.start-title')
  await titel.evaluate((el) => (el as HTMLElement).focus())
  await page.mouse.click(1, 1)
  await titel.evaluate((el) => (el as HTMLElement).focus())
  const stijl = await titel.evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(['none', 'auto']).toContain(stijl)
})

test('toetsenbord: Tab loopt door de keuzes in de volgorde van de spec, met zichtbare focus', async ({ page }) => {
  await page.goto('/')
  // Naar de eerste keuze in het startscherm (de kop en de werkbalk komen eerst in de volgorde).
  await keuze(page, 'Nieuw plan').focus()
  await expect(keuze(page, 'Nieuw plan')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(keuze(page, 'Plan openen (bestand)')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(keuze(page, 'Voorbeeld bekijken')).toBeFocused()
  const outline = await keuze(page, 'Voorbeeld bekijken').evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline).not.toBe('none')
})

test('axe: geen overtredingen op het startscherm', async ({ page }) => {
  await page.goto('/')
  await expect(start(page)).toBeVisible()
  expect(await axeOvertredingen(page)).toEqual([])
})

test.describe('360 px', () => {
  test.use(telefoon)
  test('alles zichtbaar zonder horizontaal scrollen', async ({ page }) => {
    await page.goto('/')
    await expect(start(page)).toBeVisible()
    await pastOpHetScherm(page)
    expect(await axeOvertredingen(page)).toEqual([])
  })
  test('het blauwe paneel staat bovenaan en is niet hoger dan 320 px', async ({ page }) => {
    await page.goto('/')
    const paneel = await start(page).locator('.start-panel').boundingBox()
    const keuzes = await keuze(page, 'Nieuw plan').boundingBox()
    expect(paneel!.height).toBeLessThanOrEqual(320)
    expect(keuzes!.y).toBeGreaterThanOrEqual(paneel!.y + paneel!.height)
  })
})

for (const thema of ['light', 'dark'] as const) {
  test(`axe: geen overtredingen op het startscherm in het ${thema === 'light' ? 'lichte' : 'donkere'} thema`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: thema })
    await page.goto('/')
    await expect(start(page)).toBeVisible()
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), thema)
    expect(await axeOvertredingen(page)).toEqual([])
  })
}

test.describe('breed scherm (twee kolommen)', () => {
  test.use(breed)
  test('geen horizontaal scrollen en axe is schoon in beide thema\'s', async ({ page }) => {
    await page.goto('/')
    await expect(start(page)).toBeVisible()
    await pastOpHetScherm(page)
    const paneel = await start(page).locator('.start-panel').boundingBox()
    const keuzes = await keuze(page, 'Nieuw plan').boundingBox()
    expect(paneel!.x).toBe(0)
    expect(keuzes!.x).toBeGreaterThanOrEqual(paneel!.width)
    for (const thema of ['light', 'dark']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), thema)
      expect(await axeOvertredingen(page)).toEqual([])
    }
  })
})

test.describe('tablet (768 px)', () => {
  test.use(tablet)
  test('alles zichtbaar zonder horizontaal scrollen', async ({ page }) => {
    await page.goto('/')
    await expect(start(page)).toBeVisible()
    await pastOpHetScherm(page)
    expect(await axeOvertredingen(page)).toEqual([])
  })
})

test('"Voorbeeld bekijken" toont het voorbeeld met een melding en bewaart niets', async ({ page }) => {
  const verzoeken: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost')) verzoeken.push(r.url())
  })
  await page.goto('/')
  await keuze(page, 'Voorbeeld bekijken').click()
  await expect(start(page)).toHaveCount(0)
  await expect(page.locator('.notices-live[role="status"]')).toContainText('Dit is een voorbeeld')
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
  expect(await page.locator('.pv-card').count()).toBeGreaterThan(3)
  // Na de autosave-tijd staat er nog steeds niets, en na herladen is het startscherm terug.
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(start(page)).toBeVisible()
  expect(verzoeken).toEqual([])
})

test.describe('voorbeeld op 360 px', () => {
  test.use(telefoon)
  test('is leesbaar zonder horizontaal scrollen', async ({ page }) => {
    await page.goto('/')
    await keuze(page, 'Voorbeeld bekijken').click()
    await toonBlad(page)
    await expect(page.locator('.pv-card').first()).toBeVisible()
    const maten = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))
    expect(maten.scroll).toBeLessThanOrEqual(maten.venster)
  })
})

test('"Verder met je laatste plan" staat via Bestand > Start en brengt het plan terug', async ({ page }) => {
  await page.goto('/')
  await keuze(page, 'Nieuw plan').click()
  await page.locator('#member-name').fill('Testkind')
  await expect(page.locator('.storage-badge')).toContainText('bewaard om')
  // Herladen: een bewaard plan opent meteen, zonder startscherm.
  await page.reload()
  await expect(page.locator('#member-name')).toHaveValue('Testkind')
  await expect(start(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Start', exact: true }).click()
  const verder = keuze(page, 'Verder met je laatste plan')
  await expect(verder).toBeVisible()
  await expect(verder).toContainText('Testkind, laatst geopend op')
  await expect(keuze(page, 'Nieuw plan')).toBeVisible()
  await verder.click()
  await expect(start(page)).toHaveCount(0)
  await expect(page.locator('#member-name')).toHaveValue('Testkind')
})

// #107, shell.md §3.1 en §9.3 K4: een app toont nooit het kiesscherm van de shell. Zonder keuze
// (geen binnenzak_gebruik) gedraagt Gezinsplan zich als gratis (B-10): startscherm, geen licentie-
// melding, geen enkel verzoek naar buiten. Tot #108 staat Gezinsplan op `/` in deze preview.
test('K4: zonder keuze geen kiesscherm, gratis gedrag en geen verzoek naar buiten', async ({ page }) => {
  const buiten: string[] = []
  await page.route('**', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue()
    buiten.push(url.host)
    return route.abort()
  })
  await page.goto('/')
  await expect(start(page)).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('binnenzak_gebruik'))).toBeNull()
  await expect(page.getByRole('heading', { name: 'Hoe wil je binnenzak gebruiken?' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Aanmelden met je organisatie/ })).toHaveCount(0)
  await expect(page.getByText(/Alleen lezen/)).toHaveCount(0)
  await keuze(page, 'Nieuw plan').click()
  await expect(page.getByText(/Alleen lezen/)).toHaveCount(0)
  expect(buiten).toEqual([])
})

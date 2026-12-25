import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { openApp, toonBlad } from './app'
import { zonderFsa } from './fsa'

/*
 * #13, ADR-0007, B-01: de modus "gedeeld toestel". Draait tegen de tweede build met
 * e2e/fixtures/config.gedeeld.json (project gedeeld-toestel in playwright.config.ts), in Chrome,
 * met de CSP aan. Alleen fictieve gegevens.
 *
 * Er is nog geen service worker; Cache Storage wordt hier zelf gevuld, zodat de test bewijst
 * dat ook een cache (van een toekomstige service worker of van elders) gewist wordt.
 */

const NAAM = 'Testkind Fictief'

test.beforeEach(async ({ page }) => {
  // Bevestigingen (afmelden, beforeunload) aanvaarden.
  page.on('dialog', (d) => d.accept())
})

const naamVeld = (page: Page) => page.locator('#member-name')

/** Alles wat deze origin blijvend (of per tabblad) kan bewaren. */
const opslag = (page: Page) =>
  page.evaluate(async () => ({
    databases: (await indexedDB.databases()).map((d) => d.name),
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    caches: await caches.keys(),
  }))

const LEEG = { databases: [], local: [], session: [], caches: [] }

/** Restanten zoals een oudere versie, de modus personal of een service worker ze zou achterlaten. */
const maakRestanten = (page: Page, naam: string) =>
  page.evaluate(async (naam) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('binnenzak-gezinsplan', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('documents').put(naam, 'restant')
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
      req.onerror = () => reject(req.error)
    })
    localStorage.setItem('gezinsplan_autosave', naam)
    sessionStorage.setItem('restant', naam)
    const cache = await caches.open('restant')
    await cache.put('/restant', new Response(naam))
  }, naam)

async function menu(page: Page, item: string) {
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('(a) de badge is zichtbaar en er is niets om de modus uit te zetten', async ({ page }) => {
  // Ook niet via een URL-parameter.
  await openApp(page, '/?deviceMode=personal')
  await expect(naamVeld(page)).toBeVisible()
  const badge = page.getByRole('button', { name: 'Gedeeld toestel' })
  await expect(badge).toBeVisible()
  await badge.click()
  await expect(page.getByText('Je organisatie heeft dit toestel ingesteld als gedeeld toestel')).toBeVisible()
  await expect(page.locator('.storage-badge')).toContainText('Alleen in dit tabblad')
  await expect(page.locator('.storage-badge')).not.toContainText('bewaard om')

  await expect(page.getByRole('switch')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /gedeeld|toestel|modus/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  const items = await page.getByRole('menuitem').allTextContents()
  expect(items).toContain('Afmelden en wissen')
  expect(items).not.toContain('Gegevens van dit toestel wissen')
  expect(items.filter((i) => /gedeeld|persoonlijk|modus/i.test(i))).toEqual([])
})

test('(b) tijdens het werken staat er niets in IndexedDB of localStorage', async ({ page }) => {
  await openApp(page)
  await menu(page, 'Voorbeeldplan laden')
  await naamVeld(page).fill(NAAM)
  await toonBlad(page)
  await page.getByLabel('Papierformaat').selectOption('A3')
  // Langer dan de debounce van de autosave (600 ms): die schrijft in shared alleen naar het geheugen.
  await page.waitForTimeout(1_500)
  const nu = await opslag(page)
  expect(nu.databases).toEqual([])
  expect(nu.local).toEqual([])
  expect(nu.caches).toEqual([])
})

test('(c) restanten worden bij de start gewist, zonder ze in te lezen', async ({ page }) => {
  await openApp(page)
  await expect(naamVeld(page)).toBeVisible()
  await maakRestanten(page, NAAM)
  await page.reload()
  // Geen migratie uit localStorage: het restant mag niet als plan verschijnen. Zonder plan toont
  // de app het startscherm (#104), met de regels voor een gedeeld toestel en zonder "Verder".
  await expect(page.locator('main.start')).toBeVisible()
  await expect(page.locator('main.start')).toContainText('Dit is een gedeeld toestel')
  await expect(page.getByRole('button', { name: 'Verder met je laatste plan' })).toHaveCount(0)
  await expect(naamVeld(page)).toHaveCount(0)
  const nu = await opslag(page)
  expect(nu.databases).toEqual([])
  expect(nu.local).toEqual([])
  expect(nu.caches).toEqual([])
  expect(await page.content()).not.toContain(NAAM)
})

test('(d) na "Afmelden en wissen" is alles leeg, ook na Vorige (ADR-0007, acceptatiecriterium 1)', async ({ page }) => {
  await openApp(page)
  await naamVeld(page).fill(NAAM)
  await maakRestanten(page, NAAM)
  await menu(page, 'Afmelden en wissen')
  await expect(page.getByRole('heading', { name: 'Je sessie is beëindigd' })).toBeVisible()
  expect(await opslag(page)).toEqual(LEEG)
  expect(await page.content()).not.toContain(NAAM)

  // Vorige en Volgende brengen het plan niet terug: de pagina met het plan bestaat niet meer.
  await page.goBack()
  expect(await page.content()).not.toContain(NAAM)
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Je sessie is beëindigd' })).toBeVisible()
  expect(await page.content()).not.toContain(NAAM)
  expect(await opslag(page)).toEqual(LEEG)

  // Een nieuwe sessie start leeg.
  await page.getByRole('button', { name: 'Nieuwe sessie starten' }).click()
  await expect(page.locator('main.start')).toBeVisible()
  await expect(naamVeld(page)).toHaveCount(0)
})

test('(e) na 14 minuten een waarschuwing, verder werken kan, na 15 minuten zonder activiteit is alles gewist', async ({ page }) => {
  await page.clock.install()
  await openApp(page)
  await naamVeld(page).fill(NAAM)
  await maakRestanten(page, NAAM)

  const waarschuwing = page.getByRole('alertdialog', { name: 'Werk je nog verder?' })
  await page.clock.runFor('13:50')
  await expect(waarschuwing).toBeHidden()
  await page.clock.runFor('00:15')
  await expect(waarschuwing).toBeVisible()
  // De focus staat op "Ik werk verder" (WCAG 2.2.1): Enter volstaat.
  await expect(page.getByRole('button', { name: 'Ik werk verder' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(waarschuwing).toBeHidden()

  // De timer is teruggezet: 14 minuten later is er nog niets gewist.
  await page.clock.runFor('13:50')
  await expect(waarschuwing).toBeHidden()
  await expect(naamVeld(page)).toHaveValue(NAAM)

  // Nu niets meer doen: waarschuwing, en daarna wissen.
  await page.clock.runFor('00:20')
  await expect(waarschuwing).toBeVisible()
  await page.clock.runFor('01:00')
  await expect(page.getByRole('heading', { name: 'Je sessie is beëindigd' })).toBeVisible()
  // Inactiviteit wist alleen dit tabblad; het scherm belooft niet dat andere tabbladen gewist zijn.
  await expect(page.getByText('Wat in dit tabblad stond, is gewist.')).toBeVisible()
  expect(await page.content()).not.toContain(NAAM)
  expect(await opslag(page)).toEqual(LEEG)
})

test('(f) een nieuw tabblad toont een leeg plan', async ({ page, context }) => {
  await openApp(page)
  await naamVeld(page).fill(NAAM)
  await page.waitForTimeout(1_000)
  const tweede = await context.newPage()
  await openApp(tweede)
  await expect(naamVeld(tweede)).toHaveValue('')
  expect(await tweede.content()).not.toContain(NAAM)
  await tweede.close()
})

test('(g) "Afmelden en wissen" in het ene tabblad wist ook het andere open tabblad (ADR-0007 §3)', async ({ page, context }) => {
  // Tabblad A en tabblad B in dezelfde browser, zoals "Tabblad dupliceren" op een leefgroep-pc.
  await openApp(page)
  await expect(naamVeld(page)).toBeVisible()
  const tabB = await context.newPage()
  tabB.on('dialog', (d) => d.accept())
  await openApp(tabB)
  await naamVeld(tabB).fill(NAAM)
  await expect(naamVeld(tabB)).toHaveValue(NAAM)

  await menu(page, 'Afmelden en wissen')
  await expect(page.getByRole('heading', { name: 'Je sessie is beëindigd' })).toBeVisible()

  // Tabblad B toont het plan niet meer, zonder dat iemand er iets deed.
  await expect(tabB.getByRole('heading', { name: 'Je sessie is beëindigd' })).toBeVisible()
  await expect(tabB.getByText('ook in de andere open tabbladen')).toBeVisible()
  expect(await tabB.content()).not.toContain(NAAM)
  expect(await opslag(tabB)).toEqual(LEEG)
  expect(await opslag(page)).toEqual(LEEG)
  await tabB.close()
})

/*
 * (h) #158, B-56 (spec weergaven.md §7 en §10): de gekozen weergave zit in het plan, dus in de
 * modus `shared` alleen in het geheugen. Niets over de weergave in localStorage, sessionStorage,
 * IndexedDB of Cache Storage, ook niet nadat de autosave liep.
 */
const fixture = (naam: string) => fileURLToPath(new URL(`../../../packages/core/fixtures/${naam}`, import.meta.url))

/** Alle sleutels en waarden die deze origin bewaart, als één tekst om in te zoeken. */
const alleOpslag = (page: Page) =>
  page.evaluate(async () => {
    const stukken: string[] = []
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) stukken.push(k, s.getItem(k) ?? '')
    stukken.push(...(await indexedDB.databases()).map((d) => d.name ?? ''), ...(await caches.keys()))
    return stukken.join('\n')
  })

async function openWeergavePlan(page: Page) {
  // Zonder File System Access: de terugval met <input type=file>, die Playwright kan bedienen.
  await zonderFsa(page)
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  // plan-v4.binnenzak heeft `view: "tabel"` (fictief plan).
  await (await kiezer).setFiles(fixture('geldig/plan-v4.binnenzak'))
  await expect(naamVeld(page)).toHaveValue('Sam')
}

test('(h) een plan met een gekozen weergave: na bewerken en autosave staat er niets over de weergave op het toestel', async ({ page }) => {
  await openWeergavePlan(page)
  await naamVeld(page).fill(NAAM)
  // Langer dan de debounce van de autosave (600 ms): die schrijft in shared alleen naar het geheugen.
  await page.waitForTimeout(1_500)
  expect(await opslag(page)).toEqual(LEEG)
  expect(await alleOpslag(page)).not.toMatch(/tabel|view|weergave/i)
})

test('(h) kiezen in de weergavegroep schrijft niets naar het toestel', async ({ page }) => {
  await openWeergavePlan(page)
  const groep = page.getByRole('group', { name: 'Toon het plan als' })
  // Met alleen de mindmap in het register is de groep verborgen (spec §7); ze verschijnt vanaf #159.
  test.skip((await groep.count()) === 0, 'De weergavegroep is pas zichtbaar vanaf #159 (tweede weergave in het register).')
  for (const knop of await groep.getByRole('button').all()) {
    await knop.click()
    await expect(knop).toHaveAttribute('aria-pressed', 'true')
  }
  await page.waitForTimeout(1_500)
  expect(await opslag(page)).toEqual(LEEG)
  expect(await alleOpslag(page)).not.toMatch(/tabel|boom|kaarten|levenswiel|mindmap|view|weergave/i)
})

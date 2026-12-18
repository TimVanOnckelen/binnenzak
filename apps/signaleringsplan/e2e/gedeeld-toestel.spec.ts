import { readFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { bewaakNetwerk } from './netwerk'

/*
 * #188, ADR-0007, B-01, B-46, spec signaleringsplan.md §5.4: de modus "gedeeld toestel" in
 * Signaleringsplan. Draait tegen de tweede build met e2e/fixtures/config.gedeeld.json (project
 * gedeeld-toestel in playwright.config.ts, inactiviteit na 10 minuten), op Chromium en WebKit, met de CSP aan en onder de netwerkbewaker
 * (ADR-0001, e2e/netwerk.ts: elk verzoek naar buiten faalt de test).
 * Alleen fictieve gegevens.
 *
 * Er is geen service worker (ADR-0017); Cache Storage wordt hier zelf gevuld, zodat de test bewijst
 * dat ook een cache (van een toekomstige service worker of van elders) gewist wordt.
 */

const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>
const tekst = (k: string) => {
  const v = nl[k]
  if (v === undefined) throw new Error(`Onbekende tekst ${k}`)
  return v
}

const NAAM = 'Testkind Fictief'
const ZIN = 'vier losse woorden hier'
const START = '/signaleringsplan/'

// Elke test loopt onder de netwerkbewaker, op de hele context (ook het tweede tabblad in (f)).
let net: Awaited<ReturnType<typeof bewaakNetwerk>>
test.beforeEach(async ({ context }) => {
  net = await bewaakNetwerk(context, [NAAM, ZIN])
})
test.afterEach(() => {
  net.geenOvertredingen()
})

/** Alles wat deze origin blijvend (of per tabblad) kan bewaren. */
const opslag = (page: Page) =>
  page.evaluate(async () => ({
    databases: (await indexedDB.databases()).map((d) => d.name),
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    caches: await caches.keys(),
    cookie: document.cookie,
  }))

async function verwachtLeeg(page: Page, context: BrowserContext, metSession = true) {
  const nu = await opslag(page)
  expect(nu.databases).toEqual([])
  expect(nu.local).toEqual([])
  expect(nu.caches).toEqual([])
  expect(nu.cookie).toBe('')
  if (metSession) expect(nu.session).toEqual([])
  expect(await context.cookies()).toEqual([])
}

/** Restanten zoals de modus personal, een andere app of een service worker ze zou achterlaten. */
const maakRestanten = (page: Page, naam: string) =>
  page.evaluate(async (naam) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('binnenzak-signaleringsplan', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('documents').put(naam, 'restant')
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
      req.onerror = () => reject(req.error)
    })
    localStorage.setItem('signaleringsplan_backup_since', '1')
    localStorage.setItem('restant', naam)
    sessionStorage.setItem('restant', naam)
    const cache = await caches.open('restant')
    await cache.put('/restant', new Response(naam))
  }, naam)

/** Haalt de File System Access API weg: Chrome volgt dan de terugval van Safari en Firefox (<a download>). */
const zonderFsa = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    delete w.showOpenFilePicker
    delete w.showSaveFilePicker
  })

const knop = (page: Page, k: string) => page.getByRole('button', { name: tekst(k), exact: true })
const voornaam = (page: Page) => page.getByLabel(tekst('editor.voornaam'), { exact: true })
/** Een knop in een menu (#222, B-70): het menu opent eerst. */
async function inMenu(page: Page, menu: 'bestand' | 'hulp', k: string) {
  await page.getByRole('button', { name: tekst(`menu.${menu}`), exact: true }).click()
  return knop(page, k)
}
const startTitel = (page: Page) => page.locator('#start-title')
const bevestiging = (page: Page) => page.getByRole('alertdialog')

async function nieuwPlan(page: Page, naam = NAAM) {
  await knop(page, 'app.nieuwPlan').click()
  await knop(page, 'sjabloon.leeg.titel').click()
  // De velden van de plankop staan in een dialoog; Escape sluit ze en de focus gaat terug.
  await page.locator('button.plan-kop-knop').click()
  await voornaam(page).fill(naam)
  await expect(page.locator('#plan-titel')).toHaveText(naam)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function afmelden(page: Page) {
  await page.getByRole('button', { name: tekst('sessie.afmelden'), exact: true }).first().click()
  await bevestiging(page).getByRole('button', { name: tekst('sessie.afmelden'), exact: true }).click()
}

test('(a) de badge is zichtbaar en er is niets om de modus te wijzigen, ook niet met ?deviceMode=personal', async ({ page }) => {
  await page.goto(`${START}?deviceMode=personal`)
  await expect(startTitel(page)).toBeVisible()
  // Twee badges (kop en startscherm), allebei met de plek van het plan: alleen dit tabblad.
  for (const badge of await page.locator('.storage-badge').all()) await expect(badge).toContainText(tekst('opslag.tabblad'))
  await expect(page.locator('.storage-badge')).toHaveCount(2)
  await expect(page.getByRole('switch')).toHaveCount(0)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  const knoppen = await page.getByRole('button').allTextContents()
  expect(knoppen).toContain(tekst('sessie.afmelden'))
  expect(knoppen).not.toContain(tekst('info.allesWissen'))
  expect(knoppen.filter((k) => /persoonlijk|modus|gedeeld toestel uit/i.test(k))).toEqual([])
  // Ook in het technische overzicht: alleen afmelden, geen schakelaar.
  await (await inMenu(page, 'hulp', 'info.openen')).click()
  const info = page.getByRole('dialog', { name: tekst('info.titel') })
  await expect(info).toBeVisible()
  await expect(info.getByRole('button', { name: tekst('sessie.afmelden'), exact: true })).toBeVisible()
  await expect(info.getByRole('switch')).toHaveCount(0)
  await expect(info.getByRole('checkbox')).toHaveCount(0)
})

test('(b) met een geopend en daarna een gesloten plan: niets in IndexedDB, localStorage, Cache Storage of cookies', async ({ page, context }) => {
  await page.goto(START)
  await nieuwPlan(page)
  // Tijd voor de lokale bewaring (die in shared alleen naar het geheugen gaat).
  await page.waitForTimeout(1_000)
  await verwachtLeeg(page, context)
  await (await inMenu(page, 'bestand', 'app.sluiten')).click()
  await expect(startTitel(page)).toBeVisible()
  await page.waitForTimeout(500)
  await verwachtLeeg(page, context)
})

test('(c) restanten worden bij de start gewist, zonder ze in te lezen', async ({ page, context }) => {
  await page.goto(START)
  await expect(startTitel(page)).toBeVisible()
  await maakRestanten(page, NAAM)
  await page.reload()
  await expect(startTitel(page)).toBeVisible()
  await expect(knop(page, 'start.verder')).toHaveCount(0)
  await expect(knop(page, 'app.bewaardPlanOpenen')).toHaveCount(0)
  // sessionStorage wist de start bewust niet (later de aanmelding, #21); afmelden wel, zie (d).
  await verwachtLeeg(page, context, false)
  expect(await page.content()).not.toContain(NAAM)
})

test('(d) na "Afmelden en wissen" is alles leeg, ook sessionStorage, ook na Vorige', async ({ page, context }) => {
  await page.goto(START)
  await nieuwPlan(page)
  await maakRestanten(page, NAAM)
  page.on('dialog', (d) => d.accept())
  await afmelden(page)
  await expect(startTitel(page)).toBeVisible()
  await expect(page.locator('.notices')).toContainText(tekst('sessie.afgemeld'))
  // De parameter is meteen uit de adresbalk gehaald.
  expect(new URL(page.url()).search).toBe('')
  await verwachtLeeg(page, context)
  expect(await page.content()).not.toContain(NAAM)

  // Vorige en Volgende brengen het plan niet terug.
  await page.goBack().catch(() => {})
  expect(await page.content()).not.toContain(NAAM)
  await page.goForward().catch(() => {})
  await page.goto(START)
  await expect(startTitel(page)).toBeVisible()
  expect(await page.content()).not.toContain(NAAM)
  await verwachtLeeg(page, context)
})

test('(e) na 9 minuten een waarschuwing, verder werken kan, na 10 minuten zonder activiteit is alles gewist', async ({ page, context }) => {
  await page.clock.install()
  await page.goto(START)
  await nieuwPlan(page)
  await maakRestanten(page, NAAM)

  const waarschuwing = page.getByRole('alertdialog', { name: tekst('idle.titel') })
  await page.clock.runFor('08:50')
  await expect(waarschuwing).toBeHidden()
  await page.clock.runFor('00:15')
  await expect(waarschuwing).toBeVisible()
  // De focus staat op "Ik werk verder" (WCAG 2.2.1): Enter volstaat.
  await expect(knop(page, 'idle.verder')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(waarschuwing).toBeHidden()

  await page.clock.runFor('08:50')
  await expect(waarschuwing).toBeHidden()
  await expect(page.locator('#plan-titel')).toHaveText(NAAM)

  await page.clock.runFor('00:20')
  await expect(waarschuwing).toBeVisible()
  await page.clock.runFor('01:00')
  await expect(startTitel(page)).toBeVisible()
  await expect(page.locator('.notices')).toContainText(tekst('sessie.tabblad'))
  expect(await page.content()).not.toContain(NAAM)
  await verwachtLeeg(page, context)
})

test('(f) twee tabbladen (B-46): activiteit in A houdt B niet open; afmelden in A wist ook B', async ({ page, context }) => {
  await page.clock.install()
  const tabA = page
  await tabA.goto(START)
  await nieuwPlan(tabA, 'Tabblad A Fictief')
  const tabB = await context.newPage()
  await tabB.goto(START)
  await nieuwPlan(tabB, NAAM)

  // Na 5 minuten werkt iemand in A; B blijft stil.
  await tabA.clock.runFor('05:00')
  await tabA.locator('button.plan-kop-knop').click()
  await voornaam(tabA).press('End')
  await voornaam(tabA).pressSequentially(' x')
  await tabA.keyboard.press('Escape')
  await tabA.clock.runFor('05:30')
  // B wist na zijn eigen termijn, A blijft open.
  await expect(startTitel(tabB)).toBeVisible()
  await expect(tabB.locator('.notices')).toContainText(tekst('sessie.tabblad'))
  expect(await tabB.content()).not.toContain(NAAM)
  await expect(tabA.locator('#plan-titel')).toBeVisible()

  // Opnieuw een plan in B; afmelden in A wist ook B, zonder dat iemand in B iets doet.
  await nieuwPlan(tabB, NAAM)
  tabA.on('dialog', (d) => d.accept())
  await afmelden(tabA)
  await expect(startTitel(tabA)).toBeVisible()
  await expect(startTitel(tabB)).toBeVisible()
  await expect(tabB.locator('.notices')).toContainText(tekst('sessie.afgemeld'))
  expect(await tabB.content()).not.toContain(NAAM)
  await verwachtLeeg(tabB, context)
  await tabB.close()
})

test('(g) downloadterugval zonder File System Access API: eerst de waarschuwing, Annuleren geeft geen download', async ({ page }) => {
  await zonderFsa(page)
  await page.goto(START)
  await nieuwPlan(page, 'Robinmarker')
  const downloads: string[] = []
  page.on('download', (d) => downloads.push(d.suggestedFilename()))

  await page.getByRole('button', { name: tekst('menu.bestand'), exact: true }).click()
  await expect(knop(page, 'app.bewarenAlsBestand')).toBeVisible()
  await expect(knop(page, 'app.bewarenVersleuteld')).toBeVisible()
  await page.keyboard.press('Escape')

  // Onversleuteld.
  await (await inMenu(page, 'bestand', 'app.bewarenAlsBestand')).click()
  await expect(bevestiging(page)).toContainText(tekst('download.sharedTekst'))
  await bevestiging(page).getByRole('button', { name: tekst('editor.annuleren'), exact: true }).click()
  await page.waitForTimeout(500)
  expect(downloads).toEqual([])
  await (await inMenu(page, 'bestand', 'app.bewarenAlsBestand')).click()
  const eerste = page.waitForEvent('download')
  await bevestiging(page).getByRole('button', { name: tekst('download.tochDownloaden'), exact: true }).click()
  expect((await eerste).suggestedFilename()).toBe('signaleringsplan.binnenzak')

  // Versleuteld: de waarschuwing komt vóór de wachtwoordzin.
  await (await inMenu(page, 'bestand', 'app.bewarenVersleuteld')).click()
  await expect(bevestiging(page)).toContainText(tekst('download.sharedTekst'))
  await expect(page.getByLabel(tekst('versleuteling.passphraseLabel'), { exact: true })).toHaveCount(0)
  await bevestiging(page).getByRole('button', { name: tekst('download.tochDownloaden'), exact: true }).click()
  await page.getByLabel(tekst('versleuteling.passphraseLabel'), { exact: true }).fill(ZIN)
  await page.getByLabel(tekst('versleuteling.passphraseRepeatLabel'), { exact: true }).fill(ZIN)
  await page.getByRole('button', { name: tekst('versleuteling.passphraseEncrypt'), exact: true }).click()
  const tweede = page.waitForEvent('download')
  await page.getByRole('button', { name: tekst('versleuteling.passphraseSave'), exact: true }).click()
  expect((await tweede).suggestedFilename()).toBe('signaleringsplan-versleuteld.binnenzak')

  expect(downloads.every((n) => !n.includes('Robinmarker'))).toBe(true)
})

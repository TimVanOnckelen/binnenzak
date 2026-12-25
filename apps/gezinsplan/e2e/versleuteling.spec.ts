import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { toonBlad, toonPlan } from './app'
import { zonderFsa } from './fsa'

/*
 * #12, laag 3 (spec docs/specs/versleuteling.md §8.2): een plan exporteren met een
 * wachtwoordzin en openen in een NIEUWE browsercontext (een ander "toestel", zonder gedeelde
 * opslag), met de juiste en met een verkeerde zin. Volledig met het toetsenbord, met de CSP aan.
 * Alleen fictieve gegevens.
 *
 * Zonder File System Access (zonderFsa): de terugval met download en upload, het pad van Safari
 * en iOS. WebKit draait hier niet: de config gebruikt bewust alleen de Chrome van het toestel
 * (geen browserdownloads, ADR-0010). De manuele testmatrix (§8.3) dekt Safari.
 */

const ZIN = 'paars konijn fietst traag'

async function voorbereiden(page: Page) {
  await zonderFsa(page)
  await page.addInitScript(() => {
    ;(window as unknown as { __violations: unknown[] }).__violations = []
    document.addEventListener('securitypolicyviolation', (e) => {
      ;(window as unknown as { __violations: unknown[] }).__violations.push(e.effectiveDirective)
    })
  })
  // De teksten van de bevestigingen, om te controleren welke de app vroeg.
  const bevestigingen: string[] = []
  page.on('dialog', (d) => {
    bevestigingen.push(d.message())
    void d.accept()
  })
  return bevestigingen
}

const violations = (page: Page) => page.evaluate(() => (window as unknown as { __violations: unknown[] }).__violations)

async function menu(page: Page, item: string) {
  // exact: het startscherm (#104) heeft ook een knop "Plan openen (bestand)".
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('versleuteld exporteren en openen op een ander toestel, met een verkeerde en de juiste zin', async ({ page, browser }) => {
  await voorbereiden(page)
  await page.goto('/')
  await menu(page, 'Voorbeeldplan laden')
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
  const kaarten = await page.locator('.pv-card').count()
  // Een lange naam: een korte ("Sam") kan toevallig in base64 voorkomen.
  await toonPlan(page)
  await page.locator('#member-name').fill('Versleuteldkind')

  await menu(page, 'Exporteren als versleuteld bestand')
  const dialoog = page.getByRole('dialog', { name: 'Versleuteld bestand maken' })
  await expect(dialoog).toBeVisible()
  await expect(dialoog).toContainText('Wij kunnen deze wachtwoordzin niet herstellen.')
  // Toetsenbord: de focus staat op de zin, Tab naar de herhaling, Enter verstuurt.
  await expect(dialoog.getByLabel('Wachtwoordzin', { exact: true })).toBeFocused()
  await page.keyboard.type('te kort')
  await page.keyboard.press('Tab')
  await page.keyboard.type('te kort')
  await page.keyboard.press('Enter')
  await expect(dialoog.getByRole('alert')).toHaveText('Kies een wachtwoordzin van minstens 12 tekens. Een paar losse woorden werkt goed.')

  await dialoog.getByLabel('Wachtwoordzin', { exact: true }).fill(ZIN)
  await dialoog.getByLabel('Wachtwoordzin herhalen').fill(ZIN)
  await dialoog.getByLabel('Wachtwoordzin herhalen').press('Enter')
  const bewaren = dialoog.getByRole('button', { name: 'Bestand bewaren' })
  await expect(bewaren).toBeFocused({ timeout: 30_000 })
  const download = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  const bestand = await download
  // Neutrale naam: niet de naam van het kind (§1.2 punt 7).
  expect(bestand.suggestedFilename()).toBe('gezinsplan-versleuteld.binnenzak')
  const pad = await bestand.path()
  const tekst = readFileSync(pad, 'utf8')
  const json = JSON.parse(tekst)
  expect(json).toMatchObject({ formatVersion: 1, app: 'gezinsplan', history: [], comments: [], lock: null })
  expect(json.encryption).toMatchObject({ alg: 'AES-GCM-256', kdf: 'PBKDF2-SHA256', keyRef: null })
  expect(tekst).not.toContain('Versleuteldkind')
  // Met spaties en leestekens: kan nooit in base64 staan.
  expect(tekst).not.toContain('Sterke punten')
  expect(await violations(page)).toEqual([])

  // Een ander "toestel": een nieuwe context deelt geen opslag of sleutels met de eerste.
  const ander = await browser.newContext()
  const page2 = await ander.newPage()
  const bevestigingen2 = await voorbereiden(page2)
  await page2.goto('/')
  await expect(page2.locator('.pv-card')).toHaveCount(0)

  const kiezer = page2.waitForEvent('filechooser')
  await menu(page2, 'Openen…')
  await (await kiezer).setFiles(pad)
  const open = page2.getByRole('dialog', { name: 'Versleuteld bestand openen' })
  await expect(open).toBeVisible()
  await expect(open.getByLabel('Wachtwoordzin', { exact: true })).toBeFocused()
  await page2.keyboard.type('dit is niet de juiste zin')
  await page2.keyboard.press('Enter')
  await expect(open.getByRole('alert')).toHaveText('De wachtwoordzin klopt niet, of het bestand is beschadigd. Probeer opnieuw.', { timeout: 30_000 })
  await expect(page2.locator('.pv-card')).toHaveCount(0)

  // fill: na de fout komt de focus terug in een volgend frame; typen zou te vroeg kunnen zijn.
  await open.getByLabel('Wachtwoordzin', { exact: true }).fill(ZIN)
  await open.getByLabel('Wachtwoordzin', { exact: true }).press('Enter')
  await expect(open).toBeHidden({ timeout: 30_000 })
  await expect(page2.locator('.pv-card')).toHaveCount(kaarten)
  await expect(page2.locator('#member-name')).toHaveValue('Versleuteldkind')

  // Geen stille klare kopie (§4.1): "Bewaren als bestand" stelt opnieuw de versleutelde export voor.
  await menu(page2, 'Bewaren als bestand')
  const opnieuw = page2.getByRole('dialog', { name: 'Versleuteld bestand maken' })
  await expect(opnieuw).toContainText('Je opende een versleuteld bestand.')
  await page2.keyboard.press('Escape')
  await expect(opnieuw).toBeHidden()

  // Ook na herladen (het plan komt dan uit de lokale opslag): nog steeds geen stille klare kopie.
  await expect(page2.getByRole('button', { name: /bewaard om/ })).toBeVisible({ timeout: 10_000 })
  await page2.reload()
  await expect(page2.locator('#member-name')).toHaveValue('Versleuteldkind')
  await menu(page2, 'Bewaren als bestand')
  await expect(page2.getByRole('dialog', { name: 'Versleuteld bestand maken' })).toContainText('Je opende een versleuteld bestand.')
  await page2.keyboard.press('Escape')

  // Ook een PNG is een klare kopie: eerst de bevestiging, pas daarna de download (§4.1).
  expect(bevestigingen2).toEqual([])
  const png = page2.waitForEvent('download')
  await menu(page2, 'Exporteren als PNG')
  await png
  expect(bevestigingen2).toEqual(['Onversleuteld bewaren? Wie het bestand heeft, kan het dan lezen zonder wachtwoordzin.'])
  expect(await violations(page2)).toEqual([])
  await ander.close()
})

/*
 * Laag 2 (§8.2): een virtuele authenticator van Chrome via CDP. Echte Windows Hello, Touch ID of
 * Face ID kan Playwright niet aansturen; dat doet de manuele testmatrix (§8.3).
 */
async function virtueleAuthenticator(page: Page, hasPrf: boolean) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf,
    },
  })
}

const naamVeld = (page: Page) => page.locator('#member-name')

// Een gewoon plan, geen voorbeeld: het voorbeeld wordt nooit bewaard (#104, B-18), dus daarmee
// test je geen versleutelde opslag.
async function planMetNaam(page: Page, naam: string) {
  await menu(page, 'Nieuw plan')
  await naamVeld(page).fill(naam)
  await expect(page.getByRole('button', { name: /bewaard om/ })).toBeVisible({ timeout: 10_000 })
}

test('passkey met PRF: aanzetten, herladen, ontgrendelscherm, ontgrendelen met het toetsenbord', async ({ page }) => {
  await voorbereiden(page)
  await page.goto('/')
  await virtueleAuthenticator(page, true)
  await planMetNaam(page, 'Passkeykind')

  await menu(page, 'Ontgrendelen met passkey…')
  const dialoog = page.getByRole('dialog', { name: 'Ontgrendelen met een passkey' })
  await expect(dialoog).toContainText('Er is geen herstel.')
  await dialoog.getByRole('button', { name: 'Passkey aanzetten' }).click()
  const nogEens = dialoog.getByRole('button', { name: 'Nog eens bevestigen' })
  const aan = dialoog.getByText('Ontgrendelen met een passkey staat aan op dit toestel.')
  await expect(nogEens.or(aan)).toBeVisible({ timeout: 15_000 })
  if (await nogEens.isVisible()) await nogEens.click()
  await expect(aan).toBeVisible({ timeout: 15_000 })
  await dialoog.getByRole('button', { name: 'Sluiten' }).click()

  // Het sleutelrecord bevat geen CryptoKey meer, alleen een omhulde DEK.
  const record = await page.evaluate(
    () =>
      new Promise<{ mode: string; heeftKey: boolean } | null>((resolve) => {
        const req = indexedDB.open('binnenzak-gezinsplan-sleutels')
        req.onsuccess = () => {
          const r = req.result.transaction('keys').objectStore('keys').get('dek')
          r.onsuccess = () => resolve(r.result ? { mode: r.result.mode, heeftKey: 'key' in r.result } : null)
        }
      }),
  )
  expect(record).toEqual({ mode: 'passkey', heeftKey: false })

  await page.reload()
  const scherm = page.getByRole('main', { name: 'Gezinsplan is vergrendeld' })
  await expect(scherm).toBeVisible()
  await expect(naamVeld(page)).toHaveCount(0)
  const knop = scherm.getByRole('button', { name: 'Ontgrendelen met passkey' })
  await expect(knop).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(naamVeld(page)).toHaveValue('Passkeykind', { timeout: 15_000 })
  expect(await violations(page)).toEqual([])
})

test('passkey kwijt: opnieuw beginnen waarschuwt vooraf en meldt na het herladen dat de passkey uit staat', async ({ page }) => {
  await zonderFsa(page)
  await page.goto('/')
  await virtueleAuthenticator(page, true)
  await planMetNaam(page, 'Kwijtkind')
  await menu(page, 'Ontgrendelen met passkey…')
  const dialoog = page.getByRole('dialog', { name: 'Ontgrendelen met een passkey' })
  await dialoog.getByRole('button', { name: 'Passkey aanzetten' }).click()
  const nogEens = dialoog.getByRole('button', { name: 'Nog eens bevestigen' })
  const aan = dialoog.getByText('Ontgrendelen met een passkey staat aan op dit toestel.')
  await expect(nogEens.or(aan)).toBeVisible({ timeout: 15_000 })
  if (await nogEens.isVisible()) await nogEens.click()
  await expect(aan).toBeVisible({ timeout: 15_000 })
  await dialoog.getByRole('button', { name: 'Sluiten' }).click()

  await page.reload()
  const scherm = page.getByRole('main', { name: 'Gezinsplan is vergrendeld' })
  await expect(scherm).toBeVisible()
  await scherm.getByRole('button', { name: 'Passkey kwijt?' }).click()
  const bevestigingen: string[] = []
  page.on('dialog', (d) => {
    bevestigingen.push(d.message())
    void d.accept()
  })
  await scherm.getByRole('button', { name: 'Opnieuw beginnen' }).click()
  // Na het herladen: het lege plan, en de melding dat de passkey uit staat.
  await expect(page.getByText('Ontgrendelen met een passkey staat nu uit', { exact: false })).toBeVisible({ timeout: 15_000 })
  await expect(scherm).toHaveCount(0)
  // Er staat geen plan meer op het toestel, dus het startscherm (#104); het oude plan is weg.
  await expect(page.locator('main.start')).toBeVisible()
  await expect(page.getByText('Kwijtkind')).toHaveCount(0)
  expect(bevestigingen).toHaveLength(1)
  expect(bevestigingen[0]).toContain('passkey')
  // De vlag is weg en bevatte geen inhoud: na nog een herlaadbeurt geen melding meer.
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0)
  await page.reload()
  await expect(page.locator('main.start')).toBeVisible()
  await expect(page.getByText('Ontgrendelen met een passkey staat nu uit', { exact: false })).toHaveCount(0)
})

test('passkey zonder PRF: een nette melding, en de app werkt verder met de toestelsleutel', async ({ page }) => {
  await voorbereiden(page)
  await page.goto('/')
  await virtueleAuthenticator(page, false)
  await planMetNaam(page, 'ZonderPrf')

  await menu(page, 'Ontgrendelen met passkey…')
  const dialoog = page.getByRole('dialog', { name: 'Ontgrendelen met een passkey' })
  const knop = dialoog.getByRole('button', { name: 'Passkey aanzetten' })
  const uitleg = dialoog.getByText('Ontgrendelen met een passkey kan niet op dit toestel.', { exact: false })
  // Zegt de browser vooraf al nee, dan is er geen knop; anders blijkt het bij het registreren.
  await expect(knop.or(uitleg)).toBeVisible()
  if (await knop.isVisible()) await knop.click()
  await expect(uitleg).toBeVisible({ timeout: 15_000 })
  await dialoog.getByRole('button', { name: 'Sluiten' }).click()

  await page.reload()
  await expect(naamVeld(page)).toHaveValue('ZonderPrf')
  await expect(page.getByRole('main', { name: 'Gezinsplan is vergrendeld' })).toHaveCount(0)
  expect(await violations(page)).toEqual([])
})

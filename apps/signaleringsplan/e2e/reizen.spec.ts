import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { bewaakNetwerk, controleerLicentieVerzoek, type Verzoek } from './netwerk'

/*
 * #190: de gebruikersreizen van Signaleringsplan op Chromium en WebKit (B-06, B-52), tegen de
 * productiebuild met de echte headers. Elke reis loopt onder de netwerkbewaker (ADR-0001). Alleen het
 * fictieve voorbeeldplan (#175, #178); geen echte of herkenbare cliëntgegevens.
 */

const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>
const tekst = (k: string) => {
  const v = nl[k]
  if (v === undefined) throw new Error(`Onbekende tekst ${k}`)
  return v
}
const START = '/signaleringsplan/'
const NAAM = 'Testkind Fictief'

/** Chrome opent anders een native bestandskiezer; Safari heeft de File System Access API niet, dus testen we de download. */
const zonderFsa = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    delete w.showOpenFilePicker
    delete w.showSaveFilePicker
  })

const knop = (page: Page, k: string) => page.getByRole('button', { name: tekst(k), exact: true })
async function inMenu(page: Page, menu: 'bestand' | 'weergave' | 'hulp', k: string) {
  await page.getByRole('button', { name: tekst(`menu.${menu}`), exact: true }).click()
  return knop(page, k)
}

test('de netwerkbewaker meldt een verzoek buiten de toegestane domeinen', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  expect(net.overtredingen()).toEqual([])
  await page.evaluate(() => fetch('https://voorbeeld.invalid/x').catch(() => null))
  await expect.poll(() => net.overtredingen().join('\n')).toContain('voorbeeld.invalid')
})

test('de netwerkbewaker meldt tekst uit het plan in een verzoek naar de licentie-API', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  // Het verzoek dat @binnenzak/license doet (POST /v1/token, alleen Authorization) is toegestaan.
  await page.evaluate(() =>
    fetch('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: 'Bearer abc.def.ghi' } }).catch(() => null),
  )
  expect(net.overtredingen()).toEqual([])
  // Percent-encoded in de query: de bewaker decodeert vóór hij zoekt, en de query zelf is al verboden.
  await page.evaluate(() => fetch('https://api.binnenzak.be/v1/token?plan=Testkind%20Fictief', { method: 'POST' }).catch(() => null))
  await expect.poll(() => net.overtredingen()).toEqual([
    'licentie-API: extra gegevens in de url (/v1/token)',
    'plantekst naar de licentie-API (/v1/token)',
  ])
})

test('de netwerkbewaker meldt een binaire body naar de licentie-API, ook zonder herkenbare tekst', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  await page.evaluate(() =>
    fetch('https://api.binnenzak.be/v1/token', { method: 'POST', body: new Uint8Array([0, 159, 146, 150]) }).catch(() => null),
  )
  await expect.poll(() => net.overtredingen()).toEqual(['licentie-API: body in het verzoek (/v1/token)'])
})

// Pure controles op controleerLicentieVerzoek, zonder browser: elke codering van de plantekst wordt
// herkend. De allowlist houdt ze sowieso tegen; deze test bewijst dat ook de tweede laag werkt.
test.describe('netwerkbewaker: gecodeerde plantekst', () => {
  const basis = 'https://api.binnenzak.be/v1/token'
  const verzoek = (over: Partial<Verzoek>): Verzoek => ({ method: 'POST', url: basis, headers: {}, body: null, ...over })
  const PLANTEKST = 'plantekst naar de licentie-API (/v1/token)'
  const geval = (naam: string, v: Verzoek, plantekst: readonly string[] = [NAAM]) =>
    test(naam, () => expect(controleerLicentieVerzoek(v, plantekst)).toContain(PLANTEKST))

  geval('percent-encoded in de url', verzoek({ url: `${basis}?plan=Testkind%20Fictief` }))
  geval('dubbel percent-encoded in de url', verzoek({ url: `${basis}?plan=Testkind%2520Fictief` }))
  geval('form-codering in de body', verzoek({ body: Buffer.from('org=x&plan=Testkind+Fictief') }))
  geval('JSON met \\u-escapes', verzoek({ body: Buffer.from('{"p":"Testkind Fict\\u0069ef"}') }), [NAAM])
  // De fixturezin uit #175 (signaleringsplan.test.ts), met accenten als JSON-escape.
  geval('accenten als JSON-escape', verzoek({ body: Buffer.from('{"p":"binnenzak fixture zin \\u00e9\\u00e9n"}') }), ['binnenzak fixture zin één'])
  geval('base64 in de body', verzoek({ body: Buffer.from(Buffer.from(NAAM).toString('base64')) }))
  geval('base64url in een header', verzoek({ headers: { 'x-extra': Buffer.from(`{"n":"${NAAM}"}`).toString('base64url') } }))
  geval('gzip in de body', verzoek({ body: gzipSync(Buffer.from(NAAM)) }))
  geval('utf-16 in de body', verzoek({ body: Buffer.from(NAAM, 'utf16le') }))
  geval('andere hoofdletters en witruimte', verzoek({ headers: { 'x-extra': 'TESTKIND\u00a0  fictief' } }))

  test('het toegelaten verzoek zonder plantekst geeft geen overtreding', () => {
    expect(controleerLicentieVerzoek(verzoek({ headers: { authorization: 'Bearer abc.def.ghi' } }), [NAAM])).toEqual([])
    expect(controleerLicentieVerzoek(verzoek({ method: 'OPTIONS' }), [NAAM])).toEqual([])
  })

  test('elk ander pad, een query of een body is verboden, ook zonder plantekst', () => {
    expect(controleerLicentieVerzoek(verzoek({ url: 'https://api.binnenzak.be/v1/licentie', method: 'GET' }))).toEqual([
      'licentie-API: GET /v1/licentie staat niet op de allowlist',
    ])
    expect(controleerLicentieVerzoek(verzoek({ url: `${basis}?x=1` }))).toEqual(['licentie-API: extra gegevens in de url (/v1/token)'])
    expect(controleerLicentieVerzoek(verzoek({ body: Buffer.from('{}') }))).toEqual(['licentie-API: body in het verzoek (/v1/token)'])
  })
})

test('reis: voorbeeld bekijken, het plan bewerken en presenteren', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  await page.getByRole('button', { name: tekst('start.voorbeeld') }).click()
  await expect(page.locator('.matrix')).toBeVisible()

  await page.locator('button.plan-kop-knop').click()
  await page.getByLabel(tekst('editor.voornaam'), { exact: true }).fill(NAAM)
  await expect(page.locator('#plan-titel')).toHaveText(NAAM)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await knop(page, 'presentatie.start').click()
  const presentatie = page.getByRole('dialog', { name: tekst('presentatie.titel') })
  await expect(presentatie).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(presentatie).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(presentatie).toBeHidden()
  await expect(page.locator('#plan-titel')).toHaveText(NAAM)
  net.geenOvertredingen()
})

test('reis: bewaren als bestand en het bestand weer openen', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await zonderFsa(page)
  await page.goto(START)
  // Het voorbeeld wordt nooit bewaard; een nieuw plan wel.
  await knop(page, 'app.nieuwPlan').click()
  await knop(page, 'sjabloon.leeg.titel').click()
  await page.locator('button.plan-kop-knop').click()
  await page.getByLabel(tekst('editor.voornaam'), { exact: true }).fill(NAAM)
  await expect(page.locator('#plan-titel')).toHaveText(NAAM)
  await page.keyboard.press('Escape')

  const download = page.waitForEvent('download')
  await (await inMenu(page, 'bestand', 'app.bewarenAlsBestand')).click()
  const bestand = await download
  expect(bestand.suggestedFilename()).toBe('signaleringsplan.binnenzak')
  const pad = await bestand.path()
  const inhoud = readFileSync(pad)

  // Sluiten en het bestand terug openen: de inhoud komt uit het bestand, niet uit het netwerk.
  await (await inMenu(page, 'bestand', 'app.sluiten')).click()
  await expect(page.locator('#start-title')).toBeVisible()
  // Er staat al een plan op dit toestel: openen vraagt eerst (window.confirm) of het vervangen mag worden.
  page.once('dialog', (d) => void d.accept())
  const kiezer = page.waitForEvent('filechooser')
  await knop(page, 'app.openen').click()
  await (await kiezer).setFiles({ name: 'signaleringsplan.binnenzak', mimeType: 'application/octet-stream', buffer: inhoud })
  await expect(page.locator('#plan-titel')).toHaveText(NAAM)
  net.geenOvertredingen()
})

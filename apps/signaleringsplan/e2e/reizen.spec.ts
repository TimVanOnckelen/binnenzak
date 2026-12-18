import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { bewaakNetwerk, controleerLicentieVerzoek, type BrowserHeaders, type Verzoek } from './netwerk'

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
/** Het token dat deze zelftests uitgeven; de bewaker eist exact dit. Tot #21 doet de app zelf geen verzoek. */
const TOKEN = 'abc.def.ghi'
const MET_TOKEN = { verwachtToken: TOKEN }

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
  const net = await bewaakNetwerk(page, [NAAM], MET_TOKEN)
  await page.goto(START)
  // Het verzoek dat @binnenzak/license doet (POST /v1/token, alleen Authorization) is toegestaan.
  await page.evaluate(() =>
    fetch('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: 'Bearer abc.def.ghi' } }).catch(() => null),
  )
  expect(net.overtredingen()).toEqual([])
  // Percent-encoded in de query: de bewaker decodeert vóór hij zoekt, en de query zelf is al verboden.
  await page.evaluate(() => fetch('https://api.binnenzak.be/v1/token?plan=Testkind%20Fictief', { method: 'POST' }).catch(() => null))
  await expect.poll(() => net.overtredingen()).toEqual(['licentie-API: extra gegevens in de url', 'plantekst naar de licentie-API'])
})

test('de netwerkbewaker meldt elk verzoek naar de licentie-API als er geen token verwacht wordt', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  await page.evaluate(() =>
    fetch('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: 'Bearer abc.def.ghi' } }).catch(() => null),
  )
  await expect.poll(() => net.overtredingen()).toContain('licentie-API: verzoek terwijl de app er geen hoort te doen')
})

test('de netwerkbewaker meldt een verzoek van een worker', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  // Een worker uit een blob (de CSP van de app laat dat toe of niet; beide eindigen in een melding).
  await page.evaluate(() => {
    const url = URL.createObjectURL(new Blob(["fetch('https://voorbeeld.invalid/w').catch(() => null)"], { type: 'text/javascript' }))
    try {
      new Worker(url)
    } catch {
      // geblokkeerd: de securitypolicyviolation hieronder telt
    }
  })
  await expect.poll(() => net.overtredingen().length).toBeGreaterThan(0)
})

test('de netwerkbewaker meldt een CSP-blokkade, ook van een afbeelding', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM])
  await page.goto(START)
  await page.evaluate(() => {
    const img = document.createElement('img')
    img.src = 'https://voorbeeld.invalid/x.png?geheim=1'
    document.body.append(img)
  })
  await expect.poll(() => net.overtredingen().join('\n')).toContain('geblokkeerd door de CSP: img-src (voorbeeld.invalid)')
  expect(net.overtredingen().join('\n')).not.toContain('geheim')
})

test('de netwerkbewaker meldt een eigen header naar de licentie-API, ook in hex', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM], MET_TOKEN)
  await page.goto(START)
  // De hex van de naam: de zoektocht herkent die niet, de header-allowlist wel.
  const hex = Array.from(new TextEncoder().encode('Testkind Fictief'), (b) => b.toString(16).padStart(2, '0')).join('')
  await page.evaluate(
    (h) =>
      fetch('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: 'Bearer abc.def.ghi', 'x-extra': h } }).catch(
        () => null,
      ),
    hex,
  )
  await expect.poll(() => net.overtredingen()).toEqual(['licentie-API: header (eigen header) staat niet op de allowlist'])
})

test('de netwerkbewaker meldt een cookie voor de licentie-API', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM], MET_TOKEN)
  await page.goto(START)
  await page.context().addCookies([{ name: 'x', value: 'y', domain: '.binnenzak.be', path: '/', secure: true }])
  await page.evaluate(() =>
    fetch('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: 'Bearer abc.def.ghi' } }).catch(() => null),
  )
  await expect.poll(() => net.overtredingen()).toEqual(['licentie-API: cookie in de browser voor dit domein'])
})

test('de netwerkbewaker meldt een binaire body naar de licentie-API, ook zonder herkenbare tekst', async ({ page }) => {
  const net = await bewaakNetwerk(page, [NAAM], MET_TOKEN)
  await page.goto(START)
  await page.evaluate(() =>
    fetch('https://api.binnenzak.be/v1/token', { method: 'POST', body: new Uint8Array([0, 159, 146, 150]) }).catch(() => null),
  )
  await expect.poll(() => net.overtredingen()).toEqual(['licentie-API: body in het verzoek'])
})

// Pure controles op controleerLicentieVerzoek, zonder browser: elke codering van de plantekst wordt
// herkend. De allowlist houdt ze sowieso tegen; deze test bewijst dat ook de tweede laag werkt.
test.describe('netwerkbewaker: gecodeerde plantekst', () => {
  const basis = 'https://api.binnenzak.be/v1/token'
  const verzoek = (over: Partial<Verzoek>): Verzoek => ({ method: 'POST', url: basis, headers: {}, body: null, ...over })
  const PLANTEKST = 'plantekst naar de licentie-API'
  const geval = (naam: string, v: Verzoek, plantekst: readonly string[] = [NAAM]) =>
    test(naam, () => expect(controleerLicentieVerzoek(v, plantekst, {}, TOKEN)).toContain(PLANTEKST))
  // Zoals Chromium ze stuurt (gemeten met allHeaders); de waarden zelf zijn willekeurig.
  const BROWSER: BrowserHeaders = { 'user-agent': 'Mozilla/5.0 Test', 'accept-language': 'nl-BE' }
  const browserHeaders = {
    accept: '*/*',
    'accept-language': 'nl-BE',
    origin: 'http://localhost:4178',
    'user-agent': 'Mozilla/5.0 Test',
    'sec-ch-ua-mobile': '?0',
    'sec-fetch-mode': 'cors',
  }
  const metHeaders = (h: Record<string, string>, methode = 'POST') =>
    controleerLicentieVerzoek(verzoek({ method: methode, headers: { ...browserHeaders, ...h } }), [NAAM], BROWSER, TOKEN)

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
    expect(controleerLicentieVerzoek(verzoek({ headers: { authorization: `Bearer ${TOKEN}` } }), [NAAM], {}, TOKEN)).toEqual([])
    expect(metHeaders({ authorization: `Bearer ${TOKEN}`, 'content-length': '0' })).toEqual([])
    expect(controleerLicentieVerzoek(verzoek({ method: 'OPTIONS' }), [NAAM], {}, TOKEN)).toEqual([])
    expect(
      metHeaders({ 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' }, 'OPTIONS'),
    ).toEqual([])
  })

  test('elke header buiten de allowlist is verboden, ook zonder herkenbare plantekst', () => {
    const hex = Buffer.from(NAAM).toString('hex')
    const regel = (naam: string, reden: string) => [`licentie-API: header ${naam} ${reden}`]
    // Hex, base32 of een hash ziet de zoektocht niet; de naam van een onbekende header komt nooit in de log.
    expect(metHeaders({ 'x-extra': hex })).toEqual(regel('(eigen header)', 'staat niet op de allowlist'))
    expect(metHeaders({ 'x-testkind-fictief': '1' })).toEqual(regel('(eigen header)', 'staat niet op de allowlist'))
    expect(metHeaders({ cookie: `p=${hex}` })).toEqual(regel('cookie', 'staat niet op de allowlist'))
    expect(metHeaders({ referer: 'http://localhost:4178/signaleringsplan/' })).toEqual(regel('referer', 'staat niet op de allowlist'))
    expect(metHeaders({ 'content-type': 'text/plain' })).toEqual(regel('content-type', 'staat niet op de allowlist'))
    expect(metHeaders({ 'content-length': '16' })).toEqual(regel('content-length', 'is niet 0'))
    // Authorization alleen als Bearer <jwt>, zonder iets erbij, en niet in de preflight.
    expect(metHeaders({ authorization: `Bearer abc.def.ghi ${hex}` })).toEqual(regel('authorization', 'is niet het verwachte token'))
    expect(metHeaders({ authorization: hex })).toEqual(regel('authorization', 'is niet het verwachte token'))
    expect(metHeaders({ authorization: `Bearer ${hex.slice(0, 12)}.${hex.slice(12, 24)}.${hex.slice(24)}` })).toEqual(
      regel('authorization', 'is niet het verwachte token'),
    )
    // Een geldig gevormde JWT die de test niet uitgaf, faalt ook: de vorm bewijst niets.
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const onbekend = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ sub: 'x', exp: 4102444800 })}.${Buffer.alloc(256, 7).toString('base64url')}`
    expect(metHeaders({ authorization: `Bearer ${onbekend}` })).toEqual(regel('authorization', 'is niet het verwachte token'))
    // Zonder verwacht token is elke Authorization een fout.
    expect(controleerLicentieVerzoek(verzoek({ headers: { authorization: `Bearer ${TOKEN}` } }), [NAAM])).toEqual(
      regel('authorization', 'is niet het verwachte token'),
    )
    expect(metHeaders({ authorization: `Bearer a.b.${'c'.repeat(9000)}` })).toEqual(regel('authorization', 'is niet het verwachte token'))
    expect(metHeaders({ authorization: `Bearer ${TOKEN}` }, 'OPTIONS')).toEqual(regel('authorization', 'in de preflight'))
    // Headers die een script kan overschrijven, hebben een vaste waarde of die van de browser.
    expect(metHeaders({ accept: hex })).toEqual(regel('accept', 'heeft een andere waarde dan */*'))
    expect(metHeaders({ 'accept-language': `nl-${hex.slice(0, 8)}` })).toEqual(regel('accept-language', 'wijkt af van de browser'))
    expect(metHeaders({ 'user-agent': hex })).toEqual(regel('user-agent', 'wijkt af van de browser'))
    expect(metHeaders({ 'cache-control': hex })).toEqual(regel('cache-control', 'heeft een andere waarde dan no-cache'))
    expect(metHeaders({ origin: 'https://elders.invalid' })).toEqual(regel('origin', 'is niet de eigen origin'))
    expect(metHeaders({ 'access-control-request-method': 'POST' })).toEqual(regel('access-control-request-method', 'is niet toegelaten'))
    // Zonder referentie van de browser is user-agent niet te controleren, en dus een fout.
    expect(controleerLicentieVerzoek(verzoek({ headers: { 'user-agent': 'x' } }))).toEqual(regel('user-agent', 'wijkt af van de browser'))
  })

  test('elk ander pad, een query of een body is verboden, ook zonder plantekst', () => {
    expect(controleerLicentieVerzoek(verzoek({ url: 'https://api.binnenzak.be/v1/licentie', method: 'GET' }))).toEqual([
      'licentie-API: methode of pad staat niet op de allowlist',
    ])
    expect(controleerLicentieVerzoek(verzoek({ url: `${basis}?x=1` }))).toEqual(['licentie-API: extra gegevens in de url'])
    expect(controleerLicentieVerzoek(verzoek({ body: Buffer.from('{}') }))).toEqual(['licentie-API: body in het verzoek'])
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

import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openApp } from './app'
import { zonderFsa } from './fsa'

/*
 * #133: afdruk en beeldexport volgen de bewaarde posities; de mindmap bewerken op tablet en smartphone.
 * Alleen fictieve gegevens (het voorbeeldplan). Geen verzoeken naar een extern domein.
 * De WebKit-tests (iPad) draaien alleen met PLAYWRIGHT_WEBKIT=1, zie playwright.config.ts.
 */

async function laadVoorbeeld(page: Page) {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

/** Tik op het midden van de kaart: niet op de menuknop of de greep in de kop (het blad is op een telefoon sterk verkleind). */
const tikMidden = async (page: Page) => {
  await kaart(page).scrollIntoViewIfNeeded()
  const b = (await kaart(page).boundingBox())!
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height * 0.7)
}
const BEDIENING = '.pv-grip, .pv-chrome, .pv-menu, .pv-done, .pv-edge, .rt-toolbar'
const kaart = (page: Page) => page.locator('.pv-card:not(.pv-sub)').first()
/** Plaats van een kaart ten opzichte van de naamkaart, in breedtes van de naamkaart: onafhankelijk van schaal en scroll. */
const rel = async (page: Page, k = kaart(page)) => {
  const [a, c] = [(await k.boundingBox())!, (await page.locator('.pv-center').boundingBox())!]
  return { x: (a.x - c.x) / c.width, y: (a.y - c.y) / c.width }
}

test.describe('afdruk en export (Chrome)', () => {
  test.beforeEach(async ({ page }) => {
    await zonderFsa(page)
  })

  test('een bestand met posities toont in een nieuw browserprofiel dezelfde onderlinge indeling', async ({ page, browser }) => {
    await laadVoorbeeld(page)
    await kaart(page).focus()
    for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowRight')
    for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowDown')
    await expect(page.getByRole('button', { name: 'Automatisch schikken' })).toBeEnabled()
    const voor = await rel(page)

    await page.getByRole('button', { name: 'Bestand' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Bewaren als bestand' }).click()
    const pad = await (await download).path()
    expect(JSON.parse(readFileSync(pad, 'utf8')).schemaVersion).toBe(3)

    // Een nieuwe context is een nieuw profiel: geen localStorage, geen IndexedDB van de eerste.
    const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
    try {
      const nieuw = await context.newPage()
      await zonderFsa(nieuw)
      await openApp(nieuw)
      await nieuw.getByRole('button', { name: 'Bestand' }).click()
      const kiezer = nieuw.waitForEvent('filechooser')
      await nieuw.getByRole('menuitem', { name: 'Openen…' }).click()
      await (await kiezer).setFiles(pad)
      await expect(nieuw.locator('.pv-card').first()).toBeVisible()
      await expect(nieuw.getByRole('button', { name: 'Automatisch schikken' })).toBeEnabled()
      const na = await rel(nieuw)
      expect(Math.abs(na.x - voor.x)).toBeLessThan(0.02)
      expect(Math.abs(na.y - voor.y)).toBeLessThan(0.02)
    } finally {
      await context.close()
    }
  })

  test('PNG en SVG: geen bediening in bewerkmodus en geen verzoek naar een extern domein', async ({ page }) => {
    const verzoeken: string[] = []
    page.on('request', (r) => verzoeken.push(r.url()))
    await laadVoorbeeld(page)
    const oorsprong = new URL(page.url()).origin
    const k = kaart(page)
    await k.focus()
    await page.keyboard.press('Enter') // bewerkmodus
    await expect(page.locator('.pv-editing')).toHaveCount(1)
    // Een tekstblok in bewerking: dan staat ook de opmaakbalk er.
    await page.locator('.pv-editing .rt-view').first().focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.pv-editing .rt-toolbar')).toHaveCount(1)
    await page.locator('.pv-editing .pv-chrome .pv-menubtn').click({ force: true }) // menu open: ook dat is bediening
    expect(await page.locator(BEDIENING).count()).toBeGreaterThan(0) // de proef is zinvol: er is bediening om te verbergen

    // De stylesheet verbergt de bediening zodra de export de klasse zet.
    const stijl = await page.evaluate((sel) => {
      const sheet = document.querySelector('.pv-sheet')!
      sheet.classList.add('pv-exporting')
      const r = sel.split(', ').map((s) => [s, [...document.querySelectorAll(s)].map((e) => getComputedStyle(e).display)] as const)
      sheet.classList.remove('pv-exporting')
      return r
    }, BEDIENING)
    for (const [, displays] of stijl) expect(displays.every((d) => d === 'none')).toBe(true)

    for (const [naam, test_] of [
      ['Exporteren als PNG', (b: Buffer) => {
        expect([...b.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
        // Afmetingen uit de IHDR-chunk: A4 liggend op 300 dpi is 3508 px breed, met de verhouding van het papier.
        const [breedte, hoogte] = [b.readUInt32BE(16), b.readUInt32BE(20)]
        expect(Math.abs(breedte - 3508)).toBeLessThanOrEqual(2)
        expect(Math.abs(breedte / hoogte - 297 / 210)).toBeLessThan(0.01)
      }],
      ['Exporteren als SVG', async (b: Buffer) => {
        const svg = b.toString('utf8')
        expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
        // De export zelf (de gekloonde DOM met ingebakken stijlen): de bediening ontbreekt of is display:none.
        const r = await page.evaluate(([x, sel]) => {
          const doc = new DOMParser().parseFromString(x, 'image/svg+xml')
          const els = [...doc.querySelectorAll(sel)]
          return {
            kaarten: doc.querySelectorAll('.pv-card').length,
            aantal: els.length,
            zichtbaar: els.filter((el) => !/display:\s*none/.test(el.getAttribute('style') ?? '')).map((el) => el.getAttribute('class')),
          }
        }, [svg, BEDIENING] as const)
        expect(r.kaarten).toBeGreaterThan(0) // de SVG bevat het plan, het is geen lege schil
        expect(r.zichtbaar).toEqual([])
      }],
    ] as const) {
      await page.getByRole('button', { name: 'Bestand' }).click()
      const download = page.waitForEvent('download')
      await page.getByRole('menuitem', { name: naam }).click()
      await test_(readFileSync(await (await download).path()))
    }
    const extern = verzoeken.filter((u) => !u.startsWith(oorsprong) && !u.startsWith('data:') && !u.startsWith('blob:'))
    expect(extern).toEqual([])
  })
})

const telefoon = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }
const ipad = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const ipadLiggend = { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }

test.describe('smartphone, 360 px', () => {
  test.use(telefoon)

  test('geen horizontale scrollbalk buiten de mindmap, ook niet met een bubble in bewerkmodus', async ({ page }) => {
    await laadVoorbeeld(page)
    const breedte = () => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))
    let b = await breedte()
    expect(b.scroll).toBeLessThanOrEqual(b.venster)
    await tikMidden(page)
    b = await breedte()
    expect(b.scroll).toBeLessThanOrEqual(b.venster)
  })

  test('geen slepen (keuze van de PO in #129, B-54): geen greep, een sleepbeweging verplaatst niets, wel verplaatsknoppen van minstens 24 px', async ({ page, browserName }) => {
    // Echte touch-events gaan hier via CDP, en dat bestaat alleen in Chromium. In WebKit zou een
    // nagebootste pointer-event niets bewijzen (geen greep, dus ook niets dat zou reageren).
    test.skip(browserName !== 'chromium', 'Touch via CDP kan alleen in Chromium.')
    await laadVoorbeeld(page)
    await expect(page.locator('.pv-grip')).toHaveCount(0)
    const k = kaart(page)
    const voor = (await k.boundingBox())!
    const client = await page.context().newCDPSession(page)
    const punt = (dx: number, dy: number) => [{ x: voor.x + voor.width / 2 + dx, y: voor.y + 20 + dy, id: 1 }]
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punt(0, 0) })
    for (const d of [10, 30, 60]) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: punt(d, d) })
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByRole('button', { name: 'Automatisch schikken' })).toBeDisabled()

    // Verplaatsen kan wel, met de verplaatsknoppen in het kaartmenu.
    await k.focus()
    await k.getByRole('button', { name: /^Verplaatsen van/ }).tap()
    for (const naam of ['Links verplaatsen', 'Rechts verplaatsen', 'Omhoog verplaatsen', 'Omlaag verplaatsen']) {
      const b = (await k.getByRole('button', { name: naam }).boundingBox())!
      expect(b.width).toBeGreaterThanOrEqual(23.5)
      expect(b.height).toBeGreaterThanOrEqual(23.5)
    }
    const menuknop = (await k.getByRole('button', { name: /^Verplaatsen van/ }).boundingBox())!
    expect(menuknop.width).toBeGreaterThanOrEqual(23.5)
    expect(menuknop.height).toBeGreaterThanOrEqual(23.5)
    await k.getByRole('button', { name: 'Omlaag verplaatsen' }).tap()
    await expect(page.getByRole('button', { name: 'Automatisch schikken' })).toBeEnabled()
  })

  test('tekstvelden in de bubble zijn minstens 16 px (iOS zoomt dan niet in)', async ({ page }) => {
    await laadVoorbeeld(page)
    await tikMidden(page)
    await expect(page.locator('.pv-editing .pv-title-input')).toBeVisible()
    const groottes = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.pv-editing :is(input, textarea, .ProseMirror, .rt-view)')]
        .filter((e) => !e.classList.contains('rt-view'))
        .map((e) => parseFloat(getComputedStyle(e).fontSize)),
    )
    expect(groottes.length).toBeGreaterThan(0)
    for (const g of groottes) expect(g).toBeGreaterThanOrEqual(16)
  })
})

for (const [naam, gebruik] of [['iPad', ipad], ['iPad liggend', ipadLiggend]] as const) {
  test.describe(`${naam}: bewerken in de bubble met het schermtoetsenbord`, () => {
    test.use(gebruik)

    test('een tik opent de bewerkmodus, typen werkt en de actieve tekstregel blijft in beeld', async ({ page }) => {
      await laadVoorbeeld(page)
      // Zoals een gebruiker: eerst inzoomen, want bij de standaardinpassing is een tekstblok maar enkele pixels hoog.
      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Inzoomen' }).tap()
      await tikMidden(page)
      await expect(page.locator('.pv-editing')).toHaveCount(1)
      const titel = page.locator('.pv-editing .pv-title-input')
      await expect(titel).toBeFocused()
      await page.keyboard.type(' extra')
      await expect(titel).toHaveValue(/ extra$/)

      // Het schermtoetsenbord neemt de onderste helft van het scherm: het zichtbare deel krimpt.
      await page.setViewportSize({ width: gebruik.viewport.width, height: 520 })
      const editor = page.locator('.pv-editing .rt-view, .pv-editing .ProseMirror').first()
      // Het tekstblok is bij deze schaal enkele pixels hoog; openen via focus en Enter (de rt-view is een knop), zoals het schermtoetsenbord dat ook kan.
      await editor.focus()
      await page.keyboard.press('Enter')
      const pm = page.locator('.pv-editing .ProseMirror').first()
      await expect(pm).toBeFocused()
      for (let i = 0; i < 12; i++) {
        await page.keyboard.type(`regel ${i}`)
        await page.keyboard.press('Enter')
      }
      await page.keyboard.type('laatste regel')
      await expect(pm).toContainText('laatste regel')
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const r = getSelection()!.getRangeAt(0)
            const el = r.startContainer.nodeType === 1 ? (r.startContainer as HTMLElement) : r.startContainer.parentElement!
            const b = (r.getClientRects()[0] ?? el.getBoundingClientRect()) as DOMRect
            const vv = window.visualViewport
            const top = vv?.offsetTop ?? 0
            const bottom = top + (vv?.height ?? window.innerHeight)
            return b.top >= top - 1 && b.bottom <= bottom + 1
          }),
        )
        .toBe(true)
      const breedte = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      expect(breedte).toBe(true)
    })
  })
}

// Spec §7.2: op een niet-actieve kaart zijn de knoppen kleiner dan 24 px; de kaart zelf is het grote tikdoel (uitzondering "equivalent").
test.describe('iPad liggend: doelgrootte van de kaartknoppen (2.5.8)', () => {
  test.use(ipadLiggend)

  test('vóór de focus kleiner dan 24 px, na een tik op de kaart minstens 44 px', async ({ page }) => {
    await laadVoorbeeld(page)
    const k = kaart(page)
    const knoppen = () => k.evaluate((el) => ['.pv-menubtn', '.pv-grip'].map((s) => { const r = el.querySelector(s)?.getBoundingClientRect(); return r ? { w: r.width, h: r.height } : null }))
    const kaartBox = (await k.boundingBox())!
    // De kaart zelf is een groot tikdoel.
    expect(kaartBox.width).toBeGreaterThanOrEqual(24)
    expect(kaartBox.height).toBeGreaterThanOrEqual(24)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const voor = (await knoppen()).filter((b) => b !== null)
    expect(voor.length).toBeGreaterThan(0)
    for (const b of voor) expect(Math.min(b!.w, b!.h)).toBeLessThan(24) // de premisse van de uitzondering: klein zonder focus
    await tikMidden(page)
    await expect(page.locator('.pv-editing')).toHaveCount(1) // de tik opent de bewerkmodus en focust de kaart
    const na = (await knoppen()).filter((b) => b !== null)
    for (const b of na) {
      expect(b!.w).toBeGreaterThanOrEqual(43.5)
      expect(b!.h).toBeGreaterThanOrEqual(43.5)
    }
  })
})

/** Alle kaarten in het coördinatenstelsel van het blad: overlappen kan dan niet door schaal of scroll. */
const kaartRechthoeken = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.pv-sheet .pv-card, .pv-sheet .pv-center')].map((e) => ({ id: e.dataset.card ?? 'naam', x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })))
const botsingen = (r: { id: string; x: number; y: number; w: number; h: number }[]) => {
  const uit: string[] = []
  for (let i = 0; i < r.length; i++)
    for (let j = i + 1; j < r.length; j++) {
      const [a, b] = [r[i], r[j]]
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) uit.push(`${a.id}/${b.id}`)
    }
  return uit
}

test.describe('automatische schikking: geen overlap (#133)', () => {
  test.use({ viewport: { width: 1366, height: 860 } })

  test('voorbeeldplan, ook als het lettertype laat laadt en de kaarten daarna groeien', async ({ page }) => {
    await page.route(/\.woff2?$/, async (route) => {
      await new Promise((klaar) => setTimeout(klaar, 1500))
      await route.continue()
    })
    await laadVoorbeeld(page)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(500)
    const r = await kaartRechthoeken(page)
    expect(r.length).toBeGreaterThan(5)
    expect(botsingen(r)).toEqual([])
    // En de ruimte tussen onderdelen is niet uitgegroeid tot gaten: een onderdeel en zijn subonderdeel liggen onder elkaar met de vaste tussenruimte.
    const sub = page.locator('.pv-card.pv-sub').first()
    const [subY, ouderEinde] = await sub.evaluate((el) => {
      const ouder = el.previousElementSibling as HTMLElement
      return [(el as HTMLElement).offsetTop, ouder.offsetTop + ouder.offsetHeight]
    })
    expect(subY - ouderEinde).toBeLessThanOrEqual(14)
  })

  test('een kaart die na het laden hoger wordt, schuift de volgende kaart mee', async ({ page }) => {
    await laadVoorbeeld(page)
    // Zoals bij een laat lettertype of later gerenderde tekst: de inhoud groeit zonder dat React opnieuw rendert.
    await page.evaluate(() => {
      const k = document.querySelector<HTMLElement>('.pv-sheet .pv-card:not(.pv-sub)')!
      const blok = document.createElement('div')
      blok.style.height = '120px'
      blok.setAttribute('data-test-groei', '')
      k.append(blok)
    })
    await expect.poll(async () => botsingen(await kaartRechthoeken(page))).toEqual([])
  })
})

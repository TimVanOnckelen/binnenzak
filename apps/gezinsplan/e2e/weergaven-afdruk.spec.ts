import AxeBuilder from '@axe-core/playwright'
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { openApp, toonBlad } from './app'
import { zonderFsa } from './fsa'

/*
 * #161: afdrukken, beeldexport en toegankelijkheid van de nieuwe weergaven (weergaven.md §9).
 * Alleen verzonnen plannen. Geen enkel verzoek naar een extern domein tijdens afdrukken of exporteren.
 * De WebKit-tests draaien alleen met PLAYWRIGHT_WEBKIT=1 (zie playwright.config.ts).
 */

const ALLE = ['Mindmap', 'Boom', 'Tabel', 'Kaarten', 'Levenswiel'] as const
type Weergave = (typeof ALLE)[number]
const VLAK: Record<Weergave, string> = { Mindmap: '.pv-card', Boom: '.boom', Tabel: '.tabel', Kaarten: '.kaarten', Levenswiel: '.wiel-svg' }
const groep = (page: Page) => page.getByRole('group', { name: 'Toon het plan als' })
const kies = async (page: Page, w: Weergave) => {
  await groep(page).getByRole('button', { name: w, exact: true }).click()
  await expect(page.locator(VLAK[w]).first()).toBeVisible()
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** Een verzonnen plan met `hoofd` onderdelen van elk `subs` subonderdelen, geopend via de bestandskiezer. */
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
  // window.print() zou een dialoog openen: hier doet het niets, zodat de test zelf `media: 'print'` emuleert.
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  await (await kiezer).setFiles(pad)
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

/**
 * Afdrukken zoals een begeleider het doet: via de knop 'Afdrukken' (met de bevestiging voor versleutelde plannen).
 * Pas dan staat `.app-weergave` op de app en komt de weergave op papier (App.tsx, app.css). Kiest eerst A4 staand.
 */
const drukAf = async (page: Page) => {
  // Staand, zoals `page.pdf({ format: 'A4' })`: de knop zet de @page-regel van de gekozen papierstand (pageRule.ts).
  await page.locator('.preview-bar select').nth(1).selectOption('portrait')
  await page.getByRole('banner').getByRole('button', { name: 'Afdrukken', exact: true }).click()
  await expect(page.locator('.app.app-weergave')).toHaveCount(1)
}

/** Aantal pagina's van een PDF: de /Count van de pagina-boom (Chrome schrijft er één). */
const paginaTelling = (pdf: Buffer) => Math.max(...[...pdf.toString('latin1').matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1])))

/** Alle verzoeken naar iets anders dan de eigen pagina, blob: of data:. */
const externeVerzoeken = (page: Page) => {
  const lijst: string[] = []
  page.on('request', (r) => {
    const u = r.url()
    if (!u.startsWith('blob:') && !u.startsWith('data:') && !u.startsWith('http://localhost:')) lijst.push(u)
  })
  return lijst
}

const axeOvertredingen = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(' | ')}`)
}

for (const breedte of [1280, 360]) {
  test.describe(`axe, alle vijf de weergaven op ${breedte} px`, () => {
    test.use({ viewport: { width: breedte, height: breedte === 360 ? 740 : 900 }, ...(breedte === 360 ? { hasTouch: true, isMobile: true } : {}) })
    for (const kleur of ['light', 'dark'] as const) {
      test(`geen overtredingen in het ${kleur === 'light' ? 'lichte' : 'donkere'} thema`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: kleur })
        await openPlan(page, info, 6, 2)
        for (const w of ALLE) {
          await kies(page, w)
          expect(await axeOvertredingen(page), w).toEqual([])
        }
      })
    }
  })
}

test('met alleen het toetsenbord door alle vijf de weergaven: aria-pressed en focus kloppen', async ({ page }, info) => {
  await openPlan(page, info, 3, 1)
  const knop = (w: Weergave) => groep(page).getByRole('button', { name: w, exact: true })
  await knop('Mindmap').focus()
  for (let i = 0; i < ALLE.length; i++) {
    const w = ALLE[i]
    if (i > 0) await page.keyboard.press('Tab')
    await expect(knop(w)).toBeFocused()
    await page.keyboard.press('Enter')
    // De focus blijft op de knop die net gekozen is, en alleen die knop staat ingedrukt.
    await expect(knop(w)).toBeFocused()
    for (const ander of ALLE) await expect(knop(ander)).toHaveAttribute('aria-pressed', ander === w ? 'true' : 'false')
    await expect(page.locator(VLAK[w]).first()).toBeVisible()
  }
  // En terug met Shift+Tab en Spatie.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Space')
  await expect(knop('Kaarten')).toHaveAttribute('aria-pressed', 'true')
  await expect(knop('Kaarten')).toBeFocused()
})

test.describe('afdrukken', () => {
  test('@media print verbergt de weergavekeuze en andere bediening in elke weergave', async ({ page }, info) => {
    const verzoeken = externeVerzoeken(page)
    await openPlan(page, info, 6, 3)
    for (const w of ['Boom', 'Tabel', 'Kaarten', 'Levenswiel'] as const) {
      await kies(page, w)
      await drukAf(page)
      await page.emulateMedia({ media: 'print' })
      await expect(page.locator('.view-switch')).toBeHidden()
      await expect(page.locator('.preview-bar')).toBeHidden()
      await expect(page.locator('.editor-pane')).toBeHidden()
      await expect(page.locator('.topbar')).toBeHidden()
      await expect(page.locator('button:visible')).toHaveCount(0)
      await expect(page.locator('.view-pane')).toBeVisible()
      await page.emulateMedia({ media: 'screen' })
    }
    expect(verzoeken).toEqual([])
  })

  // Ctrl+P of het browsermenu gaan niet langs de knop en dus niet langs de bevestiging voor een plan uit een
  // versleuteld bestand. Dan komt er niets van het plan op papier: een leeg blad, net als bij de mindmap.
  test('afdrukken buiten de knop om (Ctrl+P) toont niets van het plan', async ({ page }, info) => {
    await openPlan(page, info, 6, 1)
    for (const w of ALLE) {
      await kies(page, w)
      await expect(page.locator('.app-weergave')).toHaveCount(0)
      await page.emulateMedia({ media: 'print' })
      await expect(page.locator('.app')).toBeHidden()
      expect(await page.locator('body').evaluate((b) => (b as HTMLElement).innerText.includes('Onderdeel 1'))).toBe(false)
      await page.emulateMedia({ media: 'screen' })
    }
  })

  // De boom met 6 onderdelen van elk 3 subonderdelen (spec §6.1). Het wiel tekent alleen de hoofdonderdelen; hun
  // subonderdelen staan in het tekstalternatief, en een lange lijst geeft bewust meer pagina's (spec §9).
  for (const [w, subs] of [['Boom', 3], ['Levenswiel', 0]] as const) {
    test(`${w} van 6 onderdelen past op 1 staand A4`, async ({ page }, info) => {
      const verzoeken = externeVerzoeken(page)
      await openPlan(page, info, 6, subs)
      await kies(page, w)
      await drukAf(page)
      await page.emulateMedia({ media: 'print' })
      const pdf = await page.pdf({ format: 'A4', landscape: false, printBackground: true })
      expect(paginaTelling(pdf)).toBe(1)
      expect(verzoeken).toEqual([])
    })
  }

  test('in het donkere thema is de afdruk licht', async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await openPlan(page, info, 4, 1)
    for (const w of ['Boom', 'Tabel', 'Kaarten', 'Levenswiel'] as const) {
      await kies(page, w)
      await drukAf(page)
      await page.emulateMedia({ media: 'print', colorScheme: 'dark' })
      const kleuren = await page.evaluate(() => {
        const bg = (s: string) => getComputedStyle(document.querySelector(s)!).backgroundColor
        return { body: bg('body'), paneel: bg('.preview-pane'), vlak: bg('.view-pane'), tekst: getComputedStyle(document.querySelector('.view-pane')!).color }
      })
      expect(kleuren.body, w).toBe('rgb(255, 255, 255)')
      expect(kleuren.paneel, w).toBe('rgb(255, 255, 255)')
      expect(kleuren.vlak, w).toBe('rgb(255, 255, 255)')
      expect(kleuren.tekst, w).toBe('rgb(34, 34, 34)')
      await page.emulateMedia({ media: 'screen', colorScheme: 'dark' })
    }
  })

  test('de tabel herhaalt de kopregel en elke kaart op een eigen blad geeft een pagina per kaart', async ({ page }, info) => {
    await openPlan(page, info, 3, 0)
    await kies(page, 'Tabel')
    await drukAf(page)
    await page.emulateMedia({ media: 'print' })
    expect(await page.locator('.tabel thead').evaluate((e) => getComputedStyle(e).display)).toBe('table-header-group')
    expect(await page.locator('.tabel tbody tr').first().evaluate((e) => getComputedStyle(e).breakInside)).toBe('avoid')
    await page.emulateMedia({ media: 'screen' })

    await kies(page, 'Kaarten')
    const optie = page.getByRole('checkbox', { name: 'Elke kaart op een eigen blad' })
    await expect(optie).not.toBeChecked()
    await drukAf(page)
    await page.emulateMedia({ media: 'print' })
    const zonder = paginaTelling(await page.pdf({ format: 'A4' }))
    await page.emulateMedia({ media: 'screen' })
    await optie.check()
    // page.pdf stuurt `afterprint`: de vorige bevestiging is voorbij, dus opnieuw via de knop.
    await drukAf(page)
    await page.emulateMedia({ media: 'print' })
    const met = paginaTelling(await page.pdf({ format: 'A4' }))
    expect(zonder).toBe(1)
    expect(met).toBe(3)
  })
})

test.describe('beeldexport', () => {
  for (const w of ['Boom', 'Tabel', 'Kaarten', 'Levenswiel'] as const) {
    for (const formaat of ['PNG', 'SVG'] as const) {
      test(`${w} als ${formaat}: een bestand, zonder verzoek naar een extern domein`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: 'dark' })
        await openPlan(page, info, 6, 2)
        await kies(page, w)
        const verzoeken = externeVerzoeken(page)
        await page.getByRole('button', { name: 'Bestand' }).click()
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: new RegExp(`Exporteren als ${formaat}`) }).click()])
        expect(download.suggestedFilename()).toMatch(new RegExp(`-gezinsplan\\.${formaat.toLowerCase()}$`))
        const bytes = await readFile(await download.path())
        expect(bytes.length).toBeGreaterThan(500)
        if (formaat === 'SVG') {
          const tekst = bytes.toString('utf8')
          expect(tekst).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
          expect(tekst).not.toMatch(/<button|<select/)
        } else {
          expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
        }
        expect(verzoeken).toEqual([])
      })
    }
  }
})

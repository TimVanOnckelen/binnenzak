import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { openApp, toonBlad } from './app'
import { nepFsa, schijf, zonderFsa } from './fsa'

/*
 * #11, ADR-0002: de autosave in IndexedDB in plaats van localStorage, en openen en bewaren als
 * bestand via de bestandsconnector. In Chrome, met de CSP aan. Alleen fictieve gegevens.
 *
 * Safari en iOS: CI draait alleen Chrome (playwright.config.ts, ADR-0010). Het pad van Safari en
 * iOS (download en upload) wordt hier getest door de File System Access API weg te halen; een
 * manuele test op een echte Mac en iPhone of iPad blijft nodig (zie de PR).
 */

const fixture = (naam: string) => fileURLToPath(new URL(`../../../packages/core/fixtures/${naam}`, import.meta.url))

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
})

const naamVeld = (page: Page) => page.locator('#member-name')
const badge = (page: Page) => page.locator('.storage-badge')

async function bestand(page: Page, item: string) {
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Wat er in localStorage staat, sleutel per sleutel. */
const localStorageSleutels = (page: Page) => page.evaluate(() => Object.keys(localStorage))

/**
 * De naam in het plan dat nu in IndexedDB staat (of null), rechtstreeks uit de database. Sinds
 * #12 is het record versleuteld: we ontsleutelen het hier zoals de app (sleutel uit
 * `binnenzak-gezinsplan-sleutels`, AAD per document), en controleren meteen dat de ruwe tekst
 * de naam niet bevat (versleuteling.md §8.1 test 1, in een echte browser).
 */
const bewaardeNaam = (page: Page) =>
  page.evaluate(async () => {
    const open = (name: string) =>
      new Promise<IDBDatabase | null>((resolve) => {
        const req = indexedDB.open(name)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
      })
    const get = <T,>(db: IDBDatabase, store: string, key: string) =>
      new Promise<T | undefined>((resolve) => {
        const r = db.transaction(store).objectStore(store).get(key)
        r.onsuccess = () => resolve(r.result as T | undefined)
      })
    const db = await open('binnenzak-gezinsplan')
    if (!db) return null
    const cur = await get<{ value: string }>(db, 'meta', 'current')
    const doc = cur ? await get<{ id: string; text: string }>(db, 'documents', cur.value) : undefined
    db.close()
    if (!doc) return null
    const rec = JSON.parse(doc.text) as { bz: string; iv: string; ct: string }
    if (rec.bz !== 'rec') throw new Error('onversleuteld record in IndexedDB')
    const keys = await open('binnenzak-gezinsplan-sleutels')
    const dek = keys ? await get<{ key: CryptoKey }>(keys, 'keys', 'dek') : undefined
    keys?.close()
    if (!dek) throw new Error('geen sleutel')
    const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes(rec.iv), additionalData: new TextEncoder().encode(`binnenzak/v1/record/gezinsplan/doc/${doc.id}`) },
      dek.key,
      bytes(rec.ct),
    )
    const name = JSON.parse(new TextDecoder().decode(plain)).payload.familyMember.name as string
    // Korte namen (zoals "Sam") kunnen toevallig in base64 voorkomen; vanaf 6 tekens niet meer.
    if (name.length >= 6 && doc.text.includes(name)) throw new Error('naam leesbaar in IndexedDB')
    return name
  })

// Een gewoon plan met een naam: het voorbeeld wordt nooit bewaard (#104, B-18), dus daarmee test je geen autosave.
async function voorbeeldMetNaam(page: Page, naam: string) {
  await openApp(page)
  await bestand(page, 'Nieuw plan')
  await naamVeld(page).fill(naam)
  await expect.poll(() => bewaardeNaam(page)).toBe(naam)
  await expect(badge(page)).toContainText('bewaard om')
}

test('een plan blijft na herladen bewaard, in IndexedDB en niet in localStorage', async ({ page }) => {
  await voorbeeldMetNaam(page, 'Testkind')
  await page.reload()
  await expect(naamVeld(page)).toHaveValue('Testkind')
  // Alleen het tijdstip van de back-upherinnering (#17), nooit inhoud.
  expect(await localStorageSleutels(page)).toEqual(['gezinsplan_backup_since'])
  const databases = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
  // Het plan, apart de sleutel van dit toestel (#12) en de lijst met recente plannen (#104); verder niets.
  expect([...databases].sort()).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', 'binnenzak-recent'])
})

test('een plan uit een oudere versie (gezinsplan_autosave) wordt gemigreerd en localStorage is daarna leeg', async ({ page }) => {
  // Geen "Nieuw plan": een bewaard leeg plan zou de migratie blokkeren.
  await page.goto('/')
  await page.evaluate((tekst) => localStorage.setItem('gezinsplan_autosave', tekst), readFileSync(fixture('import/autosave.json'), 'utf8'))
  await page.reload()
  await expect(naamVeld(page)).toHaveValue('Sam')
  expect(await localStorageSleutels(page)).toEqual([])
  // En na nog eens herladen komt het uit IndexedDB.
  await page.reload()
  await expect(naamVeld(page)).toHaveValue('Sam')
})

test('de pagina-instellingen blijven als enige in localStorage', async ({ page }) => {
  await openApp(page)
  await toonBlad(page)
  await page.getByRole('combobox', { name: 'Papierformaat' }).selectOption('A3')
  await bestand(page, 'Nieuw plan')
  await naamVeld(page).fill('Sam')
  await expect.poll(() => bewaardeNaam(page)).toBe('Sam')
  expect((await localStorageSleutels(page)).sort()).toEqual(['gezinsplan_backup_since', 'gezinsplan_page_orientation', 'gezinsplan_page_size'])
})

test('wissen haalt het plan ook uit IndexedDB', async ({ page }) => {
  await voorbeeldMetNaam(page, 'Wisbaar')
  await bestand(page, 'Gegevens van dit toestel wissen')
  await expect(page.getByText('Alle gegevens op dit toestel zijn gewist')).toBeVisible()
  await page.reload()
  // Zonder plan toont de app het startscherm (#104), niet meer een leeg plan.
  await expect(page.locator('main.start')).toBeVisible()
  await expect(naamVeld(page)).toHaveCount(0)
  expect(await localStorageSleutels(page)).toEqual([])
})

test('twee tabbladen: het tweede bewaart niet over het werk van het eerste en zegt dat', async ({ page, context }) => {
  await voorbeeldMetNaam(page, 'Tab A')
  const tweede = await context.newPage()
  tweede.on('dialog', (d) => d.accept())
  await openApp(tweede)
  await expect(naamVeld(tweede)).toHaveValue('Tab A')

  await naamVeld(page).fill('Tab A, gewijzigd')
  // Wacht tot de autosave van tab A echt gebeurd is, en wijzig dan in tab B.
  await expect.poll(() => bewaardeNaam(page)).toBe('Tab A, gewijzigd')
  await naamVeld(tweede).fill('Tab B')
  await expect(tweede.getByText('Dit plan is in een ander tabblad gewijzigd.', { exact: false })).toBeVisible()
  await expect(badge(tweede)).toContainText('automatisch bewaren staat uit')

  expect(await bewaardeNaam(page)).toBe('Tab A, gewijzigd')
  await page.reload()
  await expect(naamVeld(page)).toHaveValue('Tab A, gewijzigd')
})

/** Aantal back-ups in IndexedDB, rechtstreeks uit de database. */
const aantalKopieen = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open('binnenzak-gezinsplan')
        req.onsuccess = () => {
          const db = req.result
          const r = db.transaction('backups').objectStore('backups').count()
          r.onsuccess = () => resolve(r.result)
          r.transaction!.oncomplete = () => db.close()
        }
        req.onerror = () => resolve(-1)
      }),
  )

test('een kopie van een onleesbaar plan blijft gemeld tot ze verwijderd is, en de focus valt niet op <body>', async ({ page }) => {
  // Flaky (#76): de oude test zette localStorage ná de eerste start. Was die start al klaar, dan
  // stond de migratiemarker er en wiste de volgende start het restant ongelezen, zodat de melding
  // wegbleef. Nu staat het restant er vóór de allereerste start, precies één keer (sessionStorage
  // overleeft het herladen), zoals bij een gebruiker met een plan van een oudere versie.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('test-geplant')) return
    sessionStorage.setItem('test-geplant', '1')
    localStorage.setItem('gezinsplan_document', '{"kapot": "Fictief kind"')
  })
  await openApp(page)
  const melding = page.locator('.notice', { hasText: 'Een bewaard plan kon niet geopend worden' })
  await expect(melding).toBeVisible()
  expect(await aantalKopieen(page)).toBe(1)

  // Gesloten met het kruisje: na herladen opnieuw gemeld, geen verborgen kopie.
  await melding.getByRole('button', { name: 'Melding sluiten' }).click()
  await page.reload()
  await expect(melding).toBeVisible()

  // Verwijderen met het toetsenbord: de melding en de kopie verdwijnen, de focus blijft in de pagina.
  await melding.getByRole('button', { name: 'Kopie verwijderen' }).focus()
  await page.keyboard.press('Enter')
  await expect(melding).toHaveCount(0)
  await expect.poll(() => aantalKopieen(page)).toBe(0)
  // De focus wordt na het sluiten van de melding in het volgende frame teruggezet: wacht erop.
  await expect
    .poll(() => page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null), { timeout: 2000 })
    .toBe(true)
  await page.reload()
  await expect(page.locator('main.start')).toBeVisible()
  await expect(melding).toHaveCount(0)
})

test.describe('terugval zoals in Safari en iOS (zonder File System Access API)', () => {
  test.beforeEach(async ({ page }) => {
    await zonderFsa(page)
  })

  test('bewaren is een download en openen gaat via een bestandskiezer', async ({ page }) => {
    await voorbeeldMetNaam(page, 'Sam')
    const download = page.waitForEvent('download')
    await bestand(page, 'Bewaren als bestand')
    const bestandje = await download
    expect(bestandje.suggestedFilename()).toBe('Sam-gezinsplan.binnenzak')
    await expect(page.getByText('Bewaard als bestand in je downloads')).toBeVisible()
    // Geen gekoppeld bestand: de badge noemt er geen.
    await expect(badge(page)).not.toContainText('Ook als bestand')

    await bestand(page, 'Nieuw plan')
    await expect(naamVeld(page)).toHaveValue('')
    const kiezer = page.waitForEvent('filechooser')
    await bestand(page, 'Openen…')
    await (await kiezer).setFiles(await bestandje.path())
    await expect(naamVeld(page)).toHaveValue('Sam')

    // Opnieuw bewaren is opnieuw een download: er wordt nooit iets overschreven.
    const nogEens = page.waitForEvent('download')
    await bestand(page, 'Bewaren als bestand')
    expect((await nogEens).suggestedFilename()).toBe('Sam-gezinsplan.binnenzak')
  })
})

test.describe('native pad zoals in Chrome en Edge (nep File System Access API)', () => {
  test.beforeEach(async ({ page }) => {
    await nepFsa(page)
  })

  test('bewaren als bestand schrijft daarna terug naar hetzelfde bestand, en de badge toont het', async ({ page }) => {
    await voorbeeldMetNaam(page, 'Sam')
    await bestand(page, 'Bewaren als bestand')
    await expect(badge(page)).toContainText('Ook als bestand: Sam-gezinsplan.binnenzak')
    expect((await schijf(page)).bewaarkiezer).toBe(1)

    await naamVeld(page).fill('Sam en co')
    await bestand(page, 'Bewaren als bestand')
    await expect.poll(async () => JSON.parse((await schijf(page)).bestanden['Sam-gezinsplan.binnenzak'].tekst).payload.familyMember.name).toBe('Sam en co')
    // Geen tweede kiezer: het bestand was al gekozen.
    expect((await schijf(page)).bewaarkiezer).toBe(1)
  })

  test('een bestand dat elders gewijzigd werd, wordt niet overschreven: melding met "Bewaar als nieuw bestand"', async ({ page }) => {
    await voorbeeldMetNaam(page, 'Sam')
    await bestand(page, 'Bewaren als bestand')
    await expect(badge(page)).toContainText('Ook als bestand')
    await page.evaluate(() => window.__schijf.wijzigElders('Sam-gezinsplan.binnenzak', '{"elders":true}'))

    await bestand(page, 'Bewaren als bestand')
    await expect(page.getByText('Het bestand is intussen elders gewijzigd.', { exact: false })).toBeVisible()
    expect((await schijf(page)).bestanden['Sam-gezinsplan.binnenzak'].tekst).toBe('{"elders":true}')

    await page.evaluate(() => (window.__schijf.volgendeNaam = 'Sam-kopie.binnenzak'))
    await page.getByRole('button', { name: 'Bewaar als nieuw bestand' }).click()
    await expect(badge(page)).toContainText('Ook als bestand: Sam-kopie.binnenzak')
    const s = await schijf(page)
    expect(s.bewaarkiezer).toBe(2)
    expect(s.bestanden['Sam-gezinsplan.binnenzak'].tekst).toBe('{"elders":true}')
    expect(JSON.parse(s.bestanden['Sam-kopie.binnenzak'].tekst).payload.familyMember.name).toBe('Sam')
  })

  test('openen via de kiezer koppelt een .binnenzak-bestand; annuleren geeft geen foutmelding', async ({ page }) => {
    await openApp(page)
    await bestand(page, 'Openen…')
    await expect(page.locator('.notice')).toHaveCount(0)

    const tekst = readFileSync(fixture('geldig/plan-v4.binnenzak'), 'utf8')
    await page.evaluate((t) => {
      window.__schijf.bestanden['plan.binnenzak'] = { tekst: t, lastModified: 1 }
      window.__schijf.teOpenen = 'plan.binnenzak'
    }, tekst)
    await bestand(page, 'Openen…')
    await expect(naamVeld(page)).toHaveValue('Sam')
    await expect(badge(page)).toContainText('Ook als bestand: plan.binnenzak')
    await naamVeld(page).fill('Sam gewijzigd')
    await bestand(page, 'Bewaren als bestand')
    await expect.poll(async () => JSON.parse((await schijf(page)).bestanden['plan.binnenzak'].tekst).payload.familyMember.name).toBe('Sam gewijzigd')
    expect((await schijf(page)).bewaarkiezer).toBe(0)
  })
})

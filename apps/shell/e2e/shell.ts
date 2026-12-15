import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/*
 * Hulpmiddelen voor de e2e van de shell (#106). axe draait lokaal in de testbrowser; er gaat niets
 * naar een server. Alleen fictieve gegevens.
 */

/**
 * Elk verzoek buiten localhost laat de test falen (ADR-0001, AC #106). Via page.route('**'): ook
 * een verzoek dat de CSP zou blokkeren, telt mee, zodat de test niet op de CSP alleen steunt.
 */
export async function bewaakNetwerk(page: Page) {
  const buiten: string[] = []
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue()
    buiten.push(url.host)
    return route.abort()
  })
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') buiten.push(url.host)
  })
  return {
    geenVerzoekenBuiten: () => expect(buiten).toEqual([]),
  }
}

export const KIES_TITEL = 'Hoe wil je binnenzak gebruiken?'
export const LAUNCHER_TITEL = 'Je apps'

/**
 * Opent de launcher. Toont de shell eerst het kiesscherm (#107: eerste start, of altijd na herladen
 * in `shared`), dan kiest deze helper "Gratis", zoals een gebruiker zonder account.
 */
export async function openLauncher(page: Page, url = '/') {
  await page.goto(url)
  await kiesGratisAlsNodig(page)
}

export async function kiesGratisAlsNodig(page: Page) {
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveText(new RegExp(`^(${KIES_TITEL.replace(/\?/g, '\\?')}|${LAUNCHER_TITEL})$`))
  if ((await h1.textContent()) === KIES_TITEL) await page.getByRole('button', { name: 'Gratis, zonder account' }).click()
  await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
}

export const axeOvertredingen = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

export const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

/**
 * Zet verwijzingen rechtstreeks in `binnenzak-recent`, in exact de vorm van packages/core/src/recent.ts
 * (spec startscherm §4.1). Alleen app, sleutel en tijdstip: nooit een titel.
 */
export async function zetRecent(page: Page, refs: { key: string; at: string }[]) {
  await page.evaluate(async (refs) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('binnenzak-recent', 1)
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('refs', { keyPath: 'id' })
        store.createIndex('app', 'app', { unique: false })
      }
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('refs', 'readwrite')
        for (const r of refs) {
          tx.objectStore('refs').put({ id: `gezinsplan:indexeddb:${r.key}`, v: 1, app: 'gezinsplan', kind: 'indexeddb', key: r.key, at: r.at })
        }
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
    })
  }, refs)
}

export const databases = (page: Page) =>
  page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort())

/** Geen horizontaal scrollen (WCAG 1.4.10). */
export async function geenHorizontaalScrollen(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(scroll).toBeLessThanOrEqual(client)
}

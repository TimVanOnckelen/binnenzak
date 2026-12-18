import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CURRENT_KEY, createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import type { DevicePolicy } from '@binnenzak/core'
import { fixture } from '../../../packages/core/src/testkit'
import { historyOf } from './collab'
import { addItem, moveItem, removeItem, setItemHtml, setKopTekst } from './edit/planEdit'
import { openText } from './format/signaleringsplan'
import { t } from './i18n'
import { COALESCE_MS, UNDO_LIMIT } from './usePlan'
import { M, metMarkeringen, testSession, uuid } from './test/markeerplan'
import { chromeWindow, safariWindow } from './test/fakeFiles'
import App from './App'

/*
 * #178, acceptatiecriterium 3: ongedaan maken werkt voor toevoegen, wijzigen, verplaatsen en
 * verwijderen van een item; undo brengt het vorige PlanDoc terug (plan, geschiedenis en
 * herkomst), redo het volgende, en elke stap wordt lokaal bewaard.
 */

const T0 = Date.parse('2026-12-18T09:00:00Z')

function metPlan() {
  const ts = testSession(createFileConnector({ window: safariWindow().window }))
  ts.session.newPlan()
  ts.session.update(metMarkeringen(ts.session.snapshot().doc!.plan))
  return ts
}

const doc = (ts: ReturnType<typeof metPlan>) => ts.session.snapshot().doc!
const fase0 = (ts: ReturnType<typeof metPlan>) => doc(ts).plan.fasen[0]!

/** Leest het lokaal bewaarde plan, na de wachtrij. */
async function bewaard(ts: ReturnType<typeof metPlan>) {
  await ts.session.flush()
  const id = (await ts.store.getMeta(CURRENT_KEY)) as string
  const { text } = await ts.store.open({ connector: 'indexeddb', id, name: 'signaleringsplan', etag: '' })
  return openText(text)
}

describe('ongedaan maken in de sessie', () => {
  it.each([
    ['toevoegen', (ts: ReturnType<typeof metPlan>) => addItem(doc(ts).plan, fase0(ts).id, 'signalen', uuid())],
    ['wijzigen (tiptap-HTML)', (ts: ReturnType<typeof metPlan>) => setItemHtml(doc(ts).plan, fase0(ts).id, 'signalen', fase0(ts).signalen[0]!.id, '<p>Nieuw <em>anders</em></p><ul><li><p>a</p></li></ul>')],
    ['omlaag verplaatsen', (ts: ReturnType<typeof metPlan>) => moveItem(doc(ts).plan, fase0(ts).id, 'signalen', fase0(ts).signalen[0]!.id, 1)],
    ['omhoog verplaatsen', (ts: ReturnType<typeof metPlan>) => moveItem(doc(ts).plan, fase0(ts).id, 'signalen', fase0(ts).signalen[1]!.id, -1)],
    ['verwijderen', (ts: ReturnType<typeof metPlan>) => removeItem(doc(ts).plan, fase0(ts).id, 'signalen', fase0(ts).signalen[0]!.id)],
  ])('%s: undo geeft exact het vorige plan, redo het volgende, en beide worden lokaal bewaard', async (_naam, wijzig) => {
    const ts = metPlan()
    ts.setNow(T0 + 3_600_000)
    const voor = doc(ts)
    const nieuw = wijzig(ts)
    expect(nieuw).not.toBe(voor.plan)
    ts.session.update(nieuw, { soort: 'bewerkt' })
    const na = doc(ts)
    expect(ts.session.snapshot().canUndo).toBe(true)
    expect(ts.session.snapshot().canRedo).toBe(false)

    ts.session.undo()
    expect(doc(ts)).toBe(voor)
    expect(doc(ts).plan).toEqual(voor.plan)
    expect(historyOf(doc(ts).meta)).toEqual(historyOf(voor.meta))
    expect((await bewaard(ts)).plan).toEqual(voor.plan)
    expect(ts.session.snapshot().canRedo).toBe(true)

    ts.session.redo()
    expect(doc(ts)).toBe(na)
    expect((await bewaard(ts)).plan).toEqual(na.plan)
  })

  it('hetzelfde plan (geen wijziging) maakt geen stap', () => {
    const ts = metPlan()
    const n = doc(ts)
    ts.session.update(n.plan)
    ts.session.update(moveItem(n.plan, fase0(ts).id, 'signalen', fase0(ts).signalen[0]!.id, -1))
    ts.session.undo()
    // Alleen de stap van metMarkeringen bestond: terug naar het lege plan.
    expect(doc(ts).plan.kop.voornaam).toBe('')
  })

  it('typen in hetzelfde veld binnen 1500 ms is één stap; een ander veld of later is een nieuwe stap', () => {
    const ts = metPlan()
    const start = doc(ts)
    let tijd = T0 + 3_600_000
    for (const letter of ['a', 'ab', 'abc']) {
      ts.setNow((tijd += 400))
      ts.session.update(setKopTekst(doc(ts).plan, 'voornaam', letter), { soort: 'bewerkt', key: 'kop.voornaam' })
    }
    ts.setNow((tijd += COALESCE_MS + 1))
    ts.session.update(setKopTekst(doc(ts).plan, 'voornaam', 'abcd'), { soort: 'bewerkt', key: 'kop.voornaam' })
    ts.setNow((tijd += 100))
    ts.session.update(setKopTekst(doc(ts).plan, 'achternaam', 'x'), { soort: 'bewerkt', key: 'kop.achternaam' })

    ts.session.undo()
    expect(doc(ts).plan.kop.voornaam).toBe('abcd')
    expect(doc(ts).plan.kop.achternaam).toBe(M.achternaam)
    ts.session.undo()
    expect(doc(ts).plan.kop.voornaam).toBe('abc')
    ts.session.undo()
    expect(doc(ts)).toBe(start)
  })

  it('undo herstelt ook de geschiedenis en de herkomstvlag (volledig PlanDoc)', async () => {
    const fake = chromeWindow()
    const ts = testSession(createFileConnector({ window: fake.window }))
    ts.session.newPlan()
    fake.choose(await ts.session.encryptForFile('vier losse woorden hier'))
    expect((await ts.session.openFile()).kind).toBe('wachtwoordzin')
    await ts.session.openWithPassphrase('vier losse woorden hier')
    expect(doc(ts).encryptedOrigin).toBe(true)
    const voor = doc(ts)
    ts.session.setAuthor('An')
    ts.session.update(setKopTekst(voor.plan, 'voornaam', 'x'))
    expect(historyOf(doc(ts).meta).length).toBe(historyOf(voor.meta).length + 1)
    expect(doc(ts).encryptedOrigin).toBe(true)
    ts.session.undo()
    expect(doc(ts)).toBe(voor)
    expect(doc(ts).encryptedOrigin).toBe(true)
    expect(historyOf(doc(ts).meta)).toEqual(historyOf(voor.meta))
    // Een opmerking is ook een stap, en de herkomstvlag blijft (spec §5.4 punt 17).
    ts.session.addComment(voor.plan.kop.id, 'x')
    expect(doc(ts).encryptedOrigin).toBe(true)
    ts.session.undo()
    expect(doc(ts)).toBe(voor)
  })

  it('geen undo bij een alleen-lezen plan', async () => {
    const fake = safariWindow()
    const ts = testSession(createFileConnector({ window: fake.window }))
    fake.choose(fixture('signaleringsplan/toekomst/schema-2.binnenzak').text)
    const o = await ts.session.openFile()
    expect(o.kind === 'geopend' && o.doc.readOnly).toBe(true)
    const voor = doc(ts)
    ts.session.update(setKopTekst(voor.plan, 'voornaam', 'x'))
    ts.session.addComment(voor.plan.kop.id, 'x')
    ts.session.undo()
    ts.session.redo()
    expect(doc(ts)).toBe(voor)
    expect(ts.session.snapshot().canUndo).toBe(false)
    expect(ts.session.snapshot().canRedo).toBe(false)
  })

  it.each(['newPlan', 'openFile', 'close', 'start', 'openExample'] as const)('de stapels zijn leeg na %s', async (actie) => {
    const fake = safariWindow()
    const ts = metPlan()
    const files = createFileConnector({ window: fake.window })
    // Een eigen sessie met de nep-kiezer voor openFile.
    const s = actie === 'openFile' ? testSession(files) : ts
    if (s !== ts) {
      s.session.newPlan()
      s.session.update(metMarkeringen(s.session.snapshot().doc!.plan))
    }
    s.session.update(setKopTekst(s.session.snapshot().doc!.plan, 'voornaam', 'y'))
    s.session.undo()
    expect(s.session.snapshot().canUndo).toBe(true)
    expect(s.session.snapshot().canRedo).toBe(true)
    if (actie === 'newPlan') s.session.newPlan()
    if (actie === 'openFile') {
      fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
      await s.session.openFile()
    }
    if (actie === 'close') await s.session.close()
    if (actie === 'start') {
      await s.session.flush()
      await s.session.start()
    }
    if (actie === 'openExample') s.session.openExample(metMarkeringen(s.session.snapshot().doc!.plan))
    expect(s.session.snapshot().canUndo).toBe(false)
    expect(s.session.snapshot().canRedo).toBe(false)
    s.session.undo()
    s.session.redo()
    if (actie !== 'close') expect(s.session.snapshot().canUndo).toBe(false)
  })

  it(`houdt hoogstens ${UNDO_LIMIT} stappen bij`, () => {
    const ts = metPlan()
    for (let i = 0; i < UNDO_LIMIT + 20; i++) ts.session.update(setKopTekst(doc(ts).plan, 'voornaam', `v${i}`))
    let n = 0
    while (ts.session.snapshot().canUndo) {
      ts.session.undo()
      n++
    }
    expect(n).toBe(UNDO_LIMIT)
  })
})

describe('knoppen Ongedaan maken en Opnieuw', () => {
  let root: Root | undefined
  let host: HTMLElement
  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    host?.remove()
    vi.restoreAllMocks()
  })

  const POLICY: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))?.control as HTMLInputElement | undefined
/** De velden van de plankop staan in een dialoog (#222): die opent hier als het veld er nog niet is. */
const input = (label: string) => {
  if (!veld(label)) act(() => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')?.click())
  return veld(label) as HTMLInputElement
}

  /** Typen zoals de browser: de waarde zetten en een input-gebeurtenis. */
  const typ = (el: HTMLInputElement, waarde: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, waarde)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
  /** Bruikbaar volgens aria-disabled (de knoppen blijven focusbaar, WCAG 2.4.3). */
  const aan = (text: string) => {
    const b = button(text)!
    expect(b.disabled).toBe(false)
    return b.getAttribute('aria-disabled') !== 'true'
  }
  /** De tekst van de beleefde live region (role=status) met de meldingen. */
  const status = () => document.querySelector('.notices [role="status"]')?.textContent ?? ''
  /** Enter op een knop, zoals de browser hem activeert (jsdom doet dat niet zelf). */
  const enter = async (b: HTMLButtonElement) => {
    b.focus()
    expect(document.activeElement).toBe(b)
    await act(async () => b.click())
  }

  it('zijn aria-disabled zonder stap, bedienbaar met het toetsenbord, en Ctrl+Z werkt buiten een veld', async () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () =>
      root!.render(<App policy={POLICY} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }), indexedDB: null }} />),
    )
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(button(t('app.ongedaanMaken'))).toBeTruthy())
    expect(aan(t('app.ongedaanMaken'))).toBe(false)
    expect(aan(t('app.opnieuw'))).toBe(false)
    // Zonder stap doet een klik niets en verschijnt er geen melding.
    await enter(button(t('app.ongedaanMaken'))!)
    expect(status()).toBe('')

    typ(input(t('editor.voornaam')), 'Kim')
    expect(aan(t('app.ongedaanMaken'))).toBe(true)
    await enter(button(t('app.ongedaanMaken'))!)
    expect(input(t('editor.voornaam')).value).toBe('')
    expect(aan(t('app.ongedaanMaken'))).toBe(false)
    expect(aan(t('app.opnieuw'))).toBe(true)
    // WCAG 2.4.3: de focus blijft op de knop, niet op <body>; 4.1.3: een statusmelding zonder inhoud.
    expect(document.activeElement).toBe(button(t('app.ongedaanMaken')))
    expect(status()).toContain(t('app.ongedaanGemaakt'))
    expect(status()).not.toContain('Kim')
    await enter(button(t('app.opnieuw'))!)
    expect(input(t('editor.voornaam')).value).toBe('Kim')
    expect(document.activeElement).toBe(button(t('app.opnieuw')))
    expect(status()).toContain(t('app.opnieuwGedaan'))
    expect(status()).not.toContain(t('app.ongedaanGemaakt'))
    expect(status()).not.toContain('Kim')

    // Ctrl+Z in een veld is van het veld zelf: de app doet dan niets.
    input(t('editor.voornaam')).focus()
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
    expect(input(t('editor.voornaam')).value).toBe('Kim')
    // Met de dialoog open doet de app niets met de sneltoets; na sluiten wel (de titel van het plan toont de wijziging).
    const titel = () => host.querySelector('#plan-titel')!.textContent
    act(() => host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })))
    host.querySelector<HTMLElement>('#plan-titel')!.focus()
    expect(document.activeElement?.id).toBe('plan-titel')
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
    expect(titel()).toBe(t('app.naamloos'))
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, shiftKey: true, bubbles: true })))
    expect(titel()).toBe('Kim')
  })
})

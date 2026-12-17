// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CryptoError, type CryptoErrorCode } from '@binnenzak/core'
import { expectNothingStored, watchIndexedDb } from '../../core/src/testkit'
import {
  IdleWarning,
  PasskeySettingsView,
  PassphraseDialogView,
  SessionEndedView,
  SharedDeviceBadgeView,
  UnlockScreenView,
  type PasskeyActions,
  type PassphraseDialogTexts,
  type PasskeySettingsTexts,
  type UnlockScreenTexts,
} from './index'

// #172: de schermen van ontgrendelen, versleutelen en het gedeelde toestel, verhuisd uit
// Gezinsplan. Met dummyteksten: het pakket heeft geen eigen zinnen (B-07). De app-tests
// (PassphraseDialog.test.tsx, PasskeySettings.test.tsx, ...) blijven ongewijzigd en testen de
// echte teksten. Alleen fictieve gegevens.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

function mount(el: React.ReactElement) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(el))
  return host
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })

/** Elke tekst krijgt zijn eigen sleutel als waarde, zodat we zien waar hij terechtkomt. */
function dummy<T extends object>(keys: (keyof T)[]): T {
  return Object.fromEntries(keys.map((k) => [k, `[${String(k)}]`])) as T
}
const errorText = (code: CryptoErrorCode) => `[fout:${code}]`

/** Geen positieve tabindex: de Tab-volgorde volgt de DOM (WCAG 2.4.3). */
function expectNaturalTabOrder(el: HTMLElement) {
  for (const n of el.querySelectorAll('[tabindex]')) expect(Number(n.getAttribute('tabindex'))).toBeLessThanOrEqual(0)
}

const SECRET = 'Fictief kind Sam'

describe('UnlockScreenView', () => {
  const texts = dummy<UnlockScreenTexts>(['title', 'intro', 'button', 'busy', 'lost', 'lostIntro', 'startOver', 'startOverConfirm', 'startOverFailed'])

  it('focus op de knop; een foutcode wordt een tekst via errorText; onErrorCode krijgt alleen de code', async () => {
    const watched = watchIndexedDb()
    const onErrorCode = vi.fn()
    const el = mount(
      <UnlockScreenView
        texts={texts}
        errorText={errorText}
        onErrorCode={onErrorCode}
        onUnlock={async () => {
          throw new CryptoError('passkey-past-niet')
        }}
        onStartOver={async () => {}}
      />,
    )
    const button = el.querySelector('button')!
    expect(document.activeElement).toBe(button)
    expect(button.textContent).toBe('[button]')
    act(() => button.click())
    await flush()
    expect(el.querySelector('[role=alert]')?.textContent).toBe('[fout:passkey-past-niet]')
    expect(onErrorCode).toHaveBeenCalledWith('passkey-past-niet')
    expectNaturalTabOrder(el)
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('een onbekende fout: onErrorCode krijgt "onbekend", nooit de melding', async () => {
    const onErrorCode = vi.fn()
    const el = mount(
      <UnlockScreenView
        texts={texts}
        errorText={errorText}
        onErrorCode={onErrorCode}
        onUnlock={async () => {
          throw new Error(SECRET)
        }}
        onStartOver={async () => {}}
      />,
    )
    act(() => el.querySelector('button')!.click())
    await flush()
    expect(onErrorCode).toHaveBeenCalledWith('onbekend')
    expect(JSON.stringify(onErrorCode.mock.calls)).not.toContain('Sam')
    expect(el.textContent).not.toContain('Sam')
    expect(el.querySelector('[role=alert]')?.textContent).toBe('[fout:passkey-geannuleerd]')
  })

  it('"Opnieuw beginnen" vraagt eerst de bevestiging uit de teksten; nee doet niets', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onStartOver = vi.fn(async () => {})
    const el = mount(<UnlockScreenView texts={texts} errorText={errorText} onUnlock={async () => {}} onStartOver={onStartOver} />)
    const lost = el.querySelector<HTMLButtonElement>('button[aria-controls="unlock-lost"]')!
    act(() => lost.click())
    expect(lost.getAttribute('aria-expanded')).toBe('true')
    act(() => el.querySelector<HTMLButtonElement>('.btn-danger')!.click())
    expect(confirm).toHaveBeenCalledWith('[startOverConfirm]')
    expect(onStartOver).not.toHaveBeenCalled()
  })

  it('"Opnieuw beginnen" mislukt: eigen melding (geen passkeytekst, geen foutmelding) en de focus keert terug naar de knop', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onErrorCode = vi.fn()
    const el = mount(
      <UnlockScreenView
        texts={texts}
        errorText={errorText}
        onErrorCode={onErrorCode}
        onUnlock={async () => {}}
        onStartOver={async () => {
          throw new Error(SECRET)
        }}
      />,
    )
    act(() => el.querySelector<HTMLButtonElement>('button[aria-controls="unlock-lost"]')!.click())
    const danger = el.querySelector<HTMLButtonElement>('.btn-danger')!
    act(() => danger.focus())
    act(() => danger.click())
    expect(danger.disabled).toBe(true)
    await flush()
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(undefined)))
    })
    const alerts = el.querySelectorAll('[role=alert]')
    expect(alerts).toHaveLength(1)
    expect(alerts[0].textContent).toBe('[startOverFailed]')
    expect(el.textContent).not.toContain('passkey-geannuleerd')
    expect(el.textContent).not.toContain('Sam')
    expect(onErrorCode).not.toHaveBeenCalled()
    expect(danger.disabled).toBe(false)
    expect(document.activeElement).toBe(danger)
  })
})

// Reviewbevinding #172 (WCAG 2.4.3, 2.4.7): de ontgrendelknop houdt de focus terwijl de passkey-vraag loopt.
describe('UnlockScreenView tijdens het ontgrendelen', () => {
  const texts = dummy<UnlockScreenTexts>(['title', 'intro', 'button', 'busy', 'lost', 'lostIntro', 'startOver', 'startOverConfirm', 'startOverFailed'])

  it('aria-disabled in plaats van disabled: de focus blijft op de knop en een tweede klik doet niets', async () => {
    let klaar: () => void = () => {}
    const onUnlock = vi.fn(() => new Promise<void>((r) => { klaar = r }))
    const el = mount(<UnlockScreenView texts={texts} errorText={errorText} onUnlock={onUnlock} onStartOver={async () => {}} />)
    const button = el.querySelector('button')!
    expect(button.getAttribute('aria-disabled')).toBe('false')
    act(() => button.click())
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(button)
    act(() => button.click())
    expect(onUnlock).toHaveBeenCalledTimes(1)
    await act(async () => klaar())
    expect(button.getAttribute('aria-disabled')).toBe('false')
  })
})

describe('PassphraseDialogView', () => {
  const texts = dummy<PassphraseDialogTexts>([
    'exportTitle', 'openTitle', 'reopened', 'exportIntro', 'openIntro', 'noRecovery', 'label', 'repeatLabel', 'hint', 'show',
    'encrypting', 'opening', 'ready', 'save', 'encrypt', 'open', 'savePlain', 'cancel',
  ])
  const type = (input: HTMLInputElement, value: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const props = () => ({
    texts,
    errorText,
    onEncrypt: vi.fn(async () => 'versleuteld'),
    onSave: vi.fn(),
    onOpen: vi.fn(async () => {}),
    onFail: vi.fn(),
    onClose: vi.fn(),
  })

  it.each([false, true])('export (shared=%s): focus op het eerste veld, te korte zin geeft de tekst van zin-te-kort, niets in opslag', async (shared) => {
    const watched = watchIndexedDb()
    const p = props()
    const el = mount(<PassphraseDialogView {...p} request={{ mode: 'export' }} shared={shared} />)
    const [zin, herhaling] = el.querySelectorAll<HTMLInputElement>('input[type=password]')
    expect(document.activeElement).toBe(zin)
    expect(zin.getAttribute('autocomplete')).toBe(shared ? 'off' : 'new-password')
    type(zin, 'kort')
    type(herhaling, 'kort')
    act(() => el.querySelector('form')!.requestSubmit())
    expect(el.querySelector('[role=alert]')?.textContent).toBe('[fout:zin-te-kort]')
    expect(zin.getAttribute('aria-invalid')).toBe('true')
    expect(p.onEncrypt).not.toHaveBeenCalled()
    expectNaturalTabOrder(el)
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('export: een geldige zin wordt versleuteld, de velden zijn daarna leeg, bewaren gaat met een aparte knop', async () => {
    const watched = watchIndexedDb()
    const p = props()
    const el = mount(<PassphraseDialogView {...p} request={{ mode: 'export' }} shared />)
    const [zin, herhaling] = el.querySelectorAll<HTMLInputElement>('input[type=password]')
    type(zin, 'een lange fictieve zin')
    type(herhaling, 'een lange fictieve zin')
    act(() => el.querySelector('form')!.requestSubmit())
    await flush()
    expect(p.onEncrypt).toHaveBeenCalledWith('een lange fictieve zin')
    expect(el.querySelectorAll('input[type=password]')).toHaveLength(0)
    const save = el.querySelector<HTMLButtonElement>('.dialog-actions .btn-ink')!
    expect(document.activeElement).toBe(save)
    act(() => save.click())
    expect(p.onSave).toHaveBeenCalledWith('versleuteld')
    expect(p.onClose).toHaveBeenCalled()
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('open: een verkeerde zin vraagt opnieuw; Esc tijdens het afleiden sluit niet', async () => {
    const p = props()
    let reject!: (e: unknown) => void
    p.onOpen = vi.fn(() => new Promise<void>((_, r) => (reject = r)))
    const el = mount(<PassphraseDialogView {...p} request={{ mode: 'open' }} />)
    const zin = el.querySelector<HTMLInputElement>('input[type=password]')!
    type(zin, 'fout')
    act(() => el.querySelector('form')!.requestSubmit())
    const cancel = new Event('cancel', { cancelable: true })
    act(() => {
      el.querySelector('dialog')!.dispatchEvent(cancel)
    })
    expect(cancel.defaultPrevented).toBe(true)
    await act(async () => reject(new CryptoError('verkeerde-zin')))
    expect(el.querySelector('[role=alert]')?.textContent).toBe('[fout:verkeerde-zin]')
    expect(p.onFail).not.toHaveBeenCalled()
    expect(zin.value).toBe('')
  })
})

describe('PasskeySettingsView', () => {
  const texts = dummy<PasskeySettingsTexts>([
    'title', 'explain', 'on', 'disabledNote', 'orphan', 'noRecovery', 'twice', 'confirmAgainIntro', 'busy', 'backup', 'enable',
    'confirmAgain', 'disable', 'disableConfirm', 'close',
  ])
  const actions = (o: Partial<PasskeyActions> = {}): PasskeyActions => ({
    isOn: async () => false,
    canUse: async () => true,
    register: async () => {
      throw new CryptoError('prf-niet-beschikbaar')
    },
    confirm: async () => {
      throw new Error(SECRET)
    },
    turnOn: async () => {},
    turnOff: async () => {},
    ...o,
  })

  it('focus op de kop; prf-niet-beschikbaar wordt de tekst van die code, onErrorCode krijgt alleen de code', async () => {
    const watched = watchIndexedDb()
    const onErrorCode = vi.fn()
    const el = mount(
      <PasskeySettingsView texts={texts} errorText={errorText} onErrorCode={onErrorCode} actions={actions()} onBackup={vi.fn()} onChanged={vi.fn()} onClose={vi.fn()} />,
    )
    expect(document.activeElement).toBe(el.querySelector('h2'))
    await flush()
    const enable = [...el.querySelectorAll('button')].find((b) => b.textContent === '[enable]')!
    act(() => enable.click())
    await flush()
    expect(onErrorCode).toHaveBeenCalledWith('prf-niet-beschikbaar')
    expect(el.textContent).toContain('[fout:prf-niet-beschikbaar]')
    expect(el.textContent).toContain('[orphan]')
    expectNaturalTabOrder(el)
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('een fout zonder code: passkey-geannuleerd, nooit de melding', async () => {
    const onErrorCode = vi.fn()
    const el = mount(
      <PasskeySettingsView
        texts={texts}
        errorText={errorText}
        onErrorCode={onErrorCode}
        actions={actions({ register: async () => ({ credentialId: 'x', prfSalt: new Uint8Array(32), prf: null }) })}
        onBackup={vi.fn()}
        onChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    await flush()
    act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === '[enable]')!.click())
    await flush()
    const confirm = [...el.querySelectorAll('button')].find((b) => b.textContent === '[confirmAgain]')!
    expect(document.activeElement).toBe(confirm)
    act(() => confirm.click())
    await flush()
    expect(onErrorCode).toHaveBeenCalledWith('passkey-geannuleerd')
    expect(JSON.stringify(onErrorCode.mock.calls)).not.toContain('Sam')
    expect(el.textContent).not.toContain('Sam')
  })
})

describe('IdleWarning', () => {
  it('opent met de focus op "verder"; Esc betekent verder', () => {
    const onContinue = vi.fn()
    const el = mount(<IdleWarning msLeft={30_000} onContinue={onContinue} texts={{ title: '[title]', warning: '[warning]', continue: '[continue]' }} />)
    const dialog = el.querySelector('dialog')!
    expect(dialog.hasAttribute('open')).toBe(true)
    expect(document.activeElement?.textContent).toBe('[continue]')
    expect(el.textContent).toContain('[warning]')
    const cancel = new Event('cancel', { cancelable: true })
    act(() => {
      dialog.dispatchEvent(cancel)
    })
    expect(cancel.defaultPrevented).toBe(true)
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('zonder waarschuwing: gesloten en zonder tekst', () => {
    const el = mount(<IdleWarning msLeft={null} onContinue={vi.fn()} texts={{ title: '[title]', warning: '[warning]', continue: '[continue]' }} />)
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(false)
    expect(el.textContent).not.toContain('[warning]')
  })
})

describe('SessionEndedView', () => {
  it.each(['afgemeld', 'tabblad', 'gedeeld'] as const)('%s: focus op de titel en de tekst van die reden', async (reason) => {
    const watched = watchIndexedDb()
    const onRestart = vi.fn()
    const el = mount(
      <SessionEndedView
        reason={reason}
        wipeIncomplete
        onRestart={onRestart}
        texts={{ title: '[title]', reason: { afgemeld: '[afgemeld]', tabblad: '[tabblad]', gedeeld: '[gedeeld]' }, wipeIncomplete: '[incompleet]', restart: '[restart]' }}
      />,
    )
    expect(document.activeElement).toBe(el.querySelector('h1'))
    expect(el.textContent).toContain(`[${reason}]`)
    expect(el.querySelector('[role=alert]')?.textContent).toBe('[incompleet]')
    act(() => el.querySelector('button')!.click())
    expect(onRestart).toHaveBeenCalled()
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })
})

describe('SharedDeviceBadgeView', () => {
  it('opent met de knop, sluit met Esc en zet de focus terug', async () => {
    const watched = watchIndexedDb()
    const el = mount(<SharedDeviceBadgeView texts={{ badge: '[badge]', explain: '[uitleg]' }} />)
    const button = el.querySelector('button')!
    const panel = el.querySelector<HTMLElement>('.shared-badge-panel')!
    expect(panel.hidden).toBe(true)
    act(() => button.click())
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(panel.hidden).toBe(false)
    expect(panel.textContent).toBe('[uitleg]')
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(panel.hidden).toBe(true)
    expect(document.activeElement).toBe(button)
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })
})

// Reviewbevinding #172 (WCAG 3.3.1, 4.1.2): aria-invalid en de foutmelding horen bij het veld dat fout is.
describe('PassphraseDialogView: welk veld is fout', () => {
  const texts = dummy<PassphraseDialogTexts>([
    'exportTitle', 'openTitle', 'reopened', 'exportIntro', 'openIntro', 'noRecovery', 'label', 'repeatLabel', 'hint', 'show',
    'encrypting', 'opening', 'ready', 'save', 'encrypt', 'open', 'savePlain', 'cancel',
  ])
  const type = (input: HTMLInputElement, value: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const describedBy = (input: HTMLInputElement) => (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
  const mountExport = () =>
    mount(
      <PassphraseDialogView
        texts={texts}
        errorText={errorText}
        onEncrypt={vi.fn(async () => 'versleuteld')}
        onSave={vi.fn()}
        onOpen={vi.fn(async () => {})}
        onFail={vi.fn()}
        onClose={vi.fn()}
        request={{ mode: 'export' }}
      />,
    )

  it('zinnen verschillen: alleen het herhaalveld is ongeldig, en de melding hangt aan dat veld', () => {
    const el = mountExport()
    const [zin, herhaling] = el.querySelectorAll<HTMLInputElement>('input[type=password]')
    type(zin, 'een lange fictieve zin')
    type(herhaling, 'een andere fictieve zin')
    act(() => el.querySelector('form')!.requestSubmit())
    const fout = el.querySelector('[role=alert]')!
    expect(fout.textContent).toBe('[fout:zinnen-verschillen]')
    expect(herhaling.getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(herhaling)).toContain(fout.id)
    expect(zin.hasAttribute('aria-invalid')).toBe(false)
    expect(describedBy(zin)).not.toContain(fout.id)
    expect(document.activeElement).toBe(herhaling)
  })

  it('zin te kort: alleen het eerste veld is ongeldig, het herhaalveld verwijst niet naar de melding', () => {
    const el = mountExport()
    const [zin, herhaling] = el.querySelectorAll<HTMLInputElement>('input[type=password]')
    type(zin, 'kort')
    type(herhaling, 'kort')
    act(() => el.querySelector('form')!.requestSubmit())
    const fout = el.querySelector('[role=alert]')!
    expect(zin.getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(zin)).toContain(fout.id)
    expect(herhaling.hasAttribute('aria-invalid')).toBe(false)
    expect(describedBy(herhaling)).not.toContain(fout.id)
  })
})

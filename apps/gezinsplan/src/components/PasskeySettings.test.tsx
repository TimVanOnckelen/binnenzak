import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CryptoError, type Registration } from '@binnenzak/core'
import { PasskeySettings, type PasskeyActions } from './PasskeySettings'
import { UnlockScreen } from './UnlockScreen'
import { CRYPTO_ERROR_TEXT } from '../format/gezinsplan'
import { TEXT_PASSKEY_NO_RECOVERY, TEXT_PASSKEY_ORPHAN } from './texts'

// Spec versleuteling.md §3.3, §3.4 en §6. Alleen nep-passkeys.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.restoreAllMocks()
})

async function render(node: React.ReactNode) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(node))
  return host
}
const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)
const click = async (b: HTMLElement | undefined) => {
  expect(b).toBeDefined()
  await act(async () => b!.click())
}

const reg = (prf: boolean): Registration => ({ credentialId: 'abc', prfSalt: new Uint8Array(32), prf: prf ? new Uint8Array(32) : null })

function actions(over: Partial<PasskeyActions> = {}): PasskeyActions {
  return {
    isOn: vi.fn(async () => false),
    canUse: vi.fn(async () => null),
    register: vi.fn(async () => reg(true)),
    confirm: vi.fn(async (r) => ({ ...r, prf: new Uint8Array(32) })),
    turnOn: vi.fn(async () => {}),
    turnOff: vi.fn(async () => {}),
    ...over,
  }
}

describe('PasskeySettings', () => {
  it('stap 1: eerst de melding zonder herstel en een knop voor een back-up', async () => {
    const onBackup = vi.fn()
    const el = await render(<PasskeySettings actions={actions()} onBackup={onBackup} onChanged={() => {}} onClose={() => {}} />)
    expect(el.textContent).toContain(TEXT_PASSKEY_NO_RECOVERY)
    await click(button(el, 'Eerst een back-up bewaren'))
    expect(onBackup).toHaveBeenCalled()
  })

  it('aanzetten met PRF bij create: één klik', async () => {
    const a = actions()
    const onChanged = vi.fn()
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={onChanged} onClose={() => {}} />)
    await click(button(el, 'Passkey aanzetten'))
    expect(a.turnOn).toHaveBeenCalled()
    expect(a.confirm).not.toHaveBeenCalled()
    expect(onChanged).toHaveBeenCalledWith(true)
    expect(button(el, 'Passkey uitzetten')).toBeDefined()
  })

  it('zonder PRF bij create: een tweede, aparte bevestiging (nieuw gebruikersgebaar)', async () => {
    const a = actions({ register: vi.fn(async () => reg(false)) })
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    await click(button(el, 'Passkey aanzetten'))
    expect(a.turnOn).not.toHaveBeenCalled()
    await click(button(el, 'Nog eens bevestigen'))
    expect(a.confirm).toHaveBeenCalled()
    expect(a.turnOn).toHaveBeenCalled()
  })

  it('test 10: getClientCapabilities zegt nee: geen knop, wel de uitleg', async () => {
    const el = await render(<PasskeySettings actions={actions({ canUse: async () => false })} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    expect(button(el, 'Passkey aanzetten')).toBeUndefined()
    expect(el.textContent).toContain(CRYPTO_ERROR_TEXT['prf-niet-beschikbaar'])
  })

  it('PRF blijkt pas bij het registreren te ontbreken: nette melding en uitleg over de wees-passkey', async () => {
    const a = actions({ register: vi.fn(async () => { throw new CryptoError('prf-niet-beschikbaar') }) })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    await click(button(el, 'Passkey aanzetten'))
    expect(el.textContent).toContain(CRYPTO_ERROR_TEXT['prf-niet-beschikbaar'])
    expect(el.textContent).toContain(TEXT_PASSKEY_ORPHAN)
    expect(a.turnOn).not.toHaveBeenCalled()
    expect(JSON.stringify(spy.mock.calls)).toBe(JSON.stringify([['Passkey mislukt:', 'prf-niet-beschikbaar']]))
  })

  it('annuleren: melding, en opnieuw proberen kan', async () => {
    const a = actions({ register: vi.fn(async () => { throw new CryptoError('passkey-geannuleerd') }) })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    await click(button(el, 'Passkey aanzetten'))
    expect(el.querySelector('[role=alert]')?.textContent).toBe(CRYPTO_ERROR_TEXT['passkey-geannuleerd'])
    expect(button(el, 'Passkey aanzetten')).toBeDefined()
  })

  it('uitzetten na bevestiging', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const a = actions({ isOn: async () => true })
    const onChanged = vi.fn()
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={onChanged} onClose={() => {}} />)
    await click(button(el, 'Passkey uitzetten'))
    expect(a.turnOff).toHaveBeenCalled()
    expect(onChanged).toHaveBeenCalledWith(false)
  })
})

// WCAG 2.4.3 en 3.2.2: de knop met de focus verdwijnt bij elke weergavewissel. De focus mag dan
// niet op de dialoog of de body vallen.
describe('PasskeySettings: focus na een weergavewissel', () => {
  const title = (el: HTMLElement) => el.querySelector('#passkey-title')

  it('na aanzetten: de focus op de kop, niet op de body', async () => {
    const el = await render(<PasskeySettings actions={actions()} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    button(el, 'Passkey aanzetten')!.focus()
    await click(button(el, 'Passkey aanzetten'))
    expect(button(el, 'Passkey uitzetten')).toBeDefined()
    expect(document.activeElement).toBe(title(el))
  })

  it('tijdens het werk staat de focus op de kop', async () => {
    let resolve: (r: Registration) => void = () => {}
    const a = actions({ register: vi.fn(() => new Promise<Registration>((r) => { resolve = r })) })
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    button(el, 'Passkey aanzetten')!.focus()
    await click(button(el, 'Passkey aanzetten'))
    expect(button(el, 'Passkey aanzetten')).toBeUndefined()
    expect(document.activeElement).toBe(title(el))
    await act(async () => resolve(reg(true)))
  })

  it('de tweede bevestiging krijgt de focus, ook na een mislukte poging', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(new CryptoError('passkey-geannuleerd'))
      .mockImplementation(async (r: Registration) => ({ ...r, prf: new Uint8Array(32) }))
    const a = actions({ register: vi.fn(async () => reg(false)), confirm })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = await render(<PasskeySettings actions={a} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    await click(button(el, 'Passkey aanzetten'))
    expect(document.activeElement).toBe(button(el, 'Nog eens bevestigen'))
    await click(button(el, 'Nog eens bevestigen'))
    expect(document.activeElement).toBe(button(el, 'Nog eens bevestigen'))
    await click(button(el, 'Nog eens bevestigen'))
    expect(document.activeElement).toBe(title(el))
  })

  it('na uitzetten: de focus op de kop', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const el = await render(<PasskeySettings actions={actions({ isOn: async () => true })} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    button(el, 'Passkey uitzetten')!.focus()
    await click(button(el, 'Passkey uitzetten'))
    expect(button(el, 'Passkey aanzetten')).toBeDefined()
    expect(document.activeElement).toBe(title(el))
  })

  it('uitzetten geannuleerd: de focus blijft op de knop', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const el = await render(<PasskeySettings actions={actions({ isOn: async () => true })} onBackup={() => {}} onChanged={() => {}} onClose={() => {}} />)
    button(el, 'Passkey uitzetten')!.focus()
    await click(button(el, 'Passkey uitzetten'))
    expect(document.activeElement).toBe(button(el, 'Passkey uitzetten'))
  })
})

describe('UnlockScreen', () => {
  it('de focus op ontgrendelen; een passkey die niet past geeft de melding van §6', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const onUnlock = vi.fn(async () => {
      if (fail) throw new CryptoError('passkey-past-niet')
    })
    const el = await render(<UnlockScreen onUnlock={onUnlock} onStartOver={async () => {}} />)
    const unlockButton = button(el, 'Ontgrendelen met passkey')!
    expect(document.activeElement).toBe(unlockButton)
    await click(unlockButton)
    expect(el.querySelector('[role=alert]')?.textContent).toBe(CRYPTO_ERROR_TEXT['passkey-past-niet'])
    fail = false
    await click(unlockButton)
    expect(onUnlock).toHaveBeenCalledTimes(2)
    expect(el.querySelector('[role=alert]')).toBeNull()
  })

  it('"Passkey kwijt?" toont opnieuw beginnen, alleen na bevestiging', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onStartOver = vi.fn(async () => {})
    const el = await render(<UnlockScreen onUnlock={async () => {}} onStartOver={onStartOver} />)
    const toggle = button(el, 'Passkey kwijt?')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await click(button(el, 'Opnieuw beginnen'))
    expect(confirm).toHaveBeenCalled()
    expect(onStartOver).not.toHaveBeenCalled()
  })
})

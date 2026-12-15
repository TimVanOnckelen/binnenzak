import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CryptoError } from '@binnenzak/core'
import { PassphraseDialog, type PassphraseDialogProps } from './PassphraseDialog'
import { cryptoErrorText } from '../format/gezinsplan'
import { textPassphraseNoRecovery } from './texts'

// Spec versleuteling.md §4.1, §4.2 en §6. Alleen fictieve gegevens.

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

const ZIN = 'paars konijn fietst traag'

function render(over: Partial<PassphraseDialogProps> & Pick<PassphraseDialogProps, 'request'>) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  const props: PassphraseDialogProps = {
    onEncrypt: vi.fn(async () => 'VERSLEUTELD'),
    onSave: vi.fn(),
    onOpen: vi.fn(async () => {}),
    onFail: vi.fn(),
    onClose: vi.fn(),
    ...over,
  }
  act(() => root!.render(<PassphraseDialog {...props} />))
  const dialog = host.querySelector('dialog')!
  return { dialog, props }
}

/** Typen zoals React het ziet (de native setter, dan een input-event). */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const inputs = (d: HTMLElement) => [...d.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')]
const button = (d: HTMLElement, text: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === text)!
async function submit(d: HTMLElement) {
  await act(async () => {
    d.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

describe('PassphraseDialog: exporteren', () => {
  it('toont de verplichte waarschuwing, labels en autocomplete new-password, met de focus op de zin', () => {
    const { dialog } = render({ request: { mode: 'export' } })
    expect(dialog.open).toBe(true)
    expect(dialog.textContent).toContain(textPassphraseNoRecovery())
    const [zin, herhaling] = inputs(dialog)
    expect(zin.type).toBe('password')
    expect(zin.autocomplete).toBe('new-password')
    expect(herhaling.autocomplete).toBe('new-password')
    expect(dialog.querySelector(`label[for="${zin.id}"]`)).not.toBeNull()
    expect(dialog.querySelector(`label[for="${herhaling.id}"]`)).not.toBeNull()
    expect(document.activeElement).toBe(zin)
  })

  it('een te korte zin: fout in de dialoog, zonder te versleutelen', async () => {
    const { dialog, props } = render({ request: { mode: 'export' } })
    const [zin, herhaling] = inputs(dialog)
    type(zin, 'kort')
    type(herhaling, 'kort')
    await submit(dialog)
    expect(props.onEncrypt).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role=alert]')?.textContent).toBe(cryptoErrorText('zin-te-kort'))
    expect(zin.getAttribute('aria-invalid')).toBe('true')
    expect(zin.getAttribute('aria-describedby')).toContain(dialog.querySelector('[role=alert]')!.id)
  })

  it('twee verschillende zinnen: zinnen-verschillen, en de herhaling wordt gewist', async () => {
    const { dialog, props } = render({ request: { mode: 'export' } })
    const [zin, herhaling] = inputs(dialog)
    type(zin, ZIN)
    type(herhaling, `${ZIN}!`)
    await submit(dialog)
    expect(props.onEncrypt).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role=alert]')?.textContent).toBe(cryptoErrorText('zinnen-verschillen'))
    expect(herhaling.value).toBe('')
  })

  it('versleutelen, dan pas bewaren met een aparte klik; de velden worden gewist', async () => {
    const { dialog, props } = render({ request: { mode: 'export' } })
    const [zin, herhaling] = inputs(dialog)
    type(zin, ZIN)
    type(herhaling, ZIN)
    await submit(dialog)
    expect(props.onEncrypt).toHaveBeenCalledWith(ZIN)
    expect(props.onSave).not.toHaveBeenCalled()
    expect(inputs(dialog)).toHaveLength(0)
    expect(dialog.querySelector('[role=status]')?.textContent).toBe('Het bestand is versleuteld. Bewaar het nu.')
    const save = button(dialog, 'Bestand bewaren')
    expect(document.activeElement).toBe(save)
    act(() => save.click())
    expect(props.onSave).toHaveBeenCalledWith('VERSLEUTELD')
    expect(props.onClose).toHaveBeenCalled()
  })

  it('tonen schakelt het type van beide velden', () => {
    const { dialog } = render({ request: { mode: 'export' } })
    const box = dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!
    act(() => box.click())
    expect(inputs(dialog).map((i) => i.type)).toEqual(['text', 'text'])
  })

  it('na een geopend versleuteld bestand: onversleuteld bewaren is een aparte, expliciete knop', () => {
    const onSavePlain = vi.fn()
    const { dialog } = render({ request: { mode: 'export', reopened: true }, onSavePlain })
    act(() => button(dialog, 'Toch onversleuteld bewaren').click())
    expect(onSavePlain).toHaveBeenCalled()
  })
})

describe('PassphraseDialog: openen', () => {
  it('autocomplete current-password, één veld', () => {
    const { dialog } = render({ request: { mode: 'open' } })
    expect(inputs(dialog)).toHaveLength(1)
    expect(inputs(dialog)[0].autocomplete).toBe('current-password')
  })

  it('verkeerde zin: de melding van §6 in de dialoog, het veld leeg, opnieuw proberen kan', async () => {
    let wrong = true
    const onOpen = vi.fn(async () => {
      if (wrong) throw new CryptoError('verkeerde-zin')
    })
    const { dialog, props } = render({ request: { mode: 'open' }, onOpen })
    type(inputs(dialog)[0], 'verkeerd verkeerd')
    await submit(dialog)
    expect(dialog.querySelector('[role=alert]')?.textContent).toBe(cryptoErrorText('verkeerde-zin'))
    expect(inputs(dialog)[0].value).toBe('')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onFail).not.toHaveBeenCalled()
    wrong = false
    type(inputs(dialog)[0], ZIN)
    await submit(dialog)
    expect(props.onClose).toHaveBeenCalled()
  })

  it('een andere fout gaat naar onFail (de oproeper toont een melding)', async () => {
    const e = new CryptoError('onbekende-versleuteling')
    const { dialog, props } = render({ request: { mode: 'open' }, onOpen: vi.fn(async () => { throw e }) })
    type(inputs(dialog)[0], ZIN)
    await submit(dialog)
    expect(props.onFail).toHaveBeenCalledWith(e)
  })

  it('de zin komt in geen enkele console-oproep', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    const { dialog } = render({ request: { mode: 'open' }, onOpen: vi.fn(async () => { throw new CryptoError('verkeerde-zin') }) })
    type(inputs(dialog)[0], ZIN)
    await submit(dialog)
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain(ZIN)
  })
})

// Review #12 (ADR-0007): op een gedeeld toestel mag de wachtwoordmanager van de browser de zin
// niet aanbieden om op te slaan of invullen; de wipe van de sessie wist die opslag niet.
describe('PassphraseDialog: gedeeld toestel', () => {
  for (const mode of ['export', 'open'] as const) {
    it(`${mode}: autocomplete off en een signaal voor wachtwoordmanagers om het veld te negeren`, () => {
      const { dialog } = render({ request: { mode }, shared: true })
      expect(dialog.querySelector('form')!.getAttribute('autocomplete')).toBe('off')
      for (const input of inputs(dialog)) {
        expect(input.getAttribute('autocomplete')).toBe('off')
        expect(input.getAttribute('data-1p-ignore')).not.toBeNull()
        expect(input.getAttribute('data-lpignore')).toBe('true')
        expect(input.getAttribute('data-bwignore')).toBe('true')
        expect(input.getAttribute('data-form-type')).toBe('other')
      }
    })
  }

  it('persoonlijk toestel: de gewone autocomplete, zonder negeer-attributen', () => {
    const { dialog } = render({ request: { mode: 'export' } })
    expect(dialog.querySelector('form')!.getAttribute('autocomplete')).toBeNull()
    for (const input of inputs(dialog)) expect(input.getAttribute('data-lpignore')).toBeNull()
  })
})

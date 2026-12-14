import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { IdleWarning } from './IdleWarning'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
})

function render(msLeft: number | null, onContinue = vi.fn()) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<IdleWarning msLeft={msLeft} onContinue={onContinue} />))
  return { dialog: host.querySelector('dialog')!, onContinue }
}

describe('IdleWarning (#13, WCAG 2.2.1)', () => {
  it('is dicht zonder waarschuwing', () => {
    const { dialog } = render(null)
    expect(dialog.open).toBe(false)
  })

  it('opent als alertdialog, met de focus op "Ik werk verder" en de resterende tijd in de tekst', () => {
    const { dialog } = render(60_000)
    expect(dialog.open).toBe(true)
    expect(dialog.getAttribute('role')).toBe('alertdialog')
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Werk je nog verder?')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toContain('Over 60 seconden')
    const button = dialog.querySelector('button')!
    expect(button.textContent).toBe('Ik werk verder')
    expect(document.activeElement).toBe(button)
  })

  it('Enter op de knop en een klik: verder', () => {
    const { dialog, onContinue } = render(20_000)
    const button = dialog.querySelector('button')!
    // Enter op een gefocuste <button> is in de browser een klik; jsdom simuleert dat niet.
    act(() => button.click())
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('Esc (cancel) betekent verder, niet wissen', () => {
    const { dialog, onContinue } = render(20_000)
    const event = new Event('cancel', { cancelable: true })
    act(() => { dialog.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('sluit als de waarschuwing voorbij is', () => {
    const { dialog } = render(20_000)
    act(() => root!.render(<IdleWarning msLeft={null} onContinue={() => {}} />))
    expect(dialog.open).toBe(false)
  })
})

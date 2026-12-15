import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { InfoDialog } from './InfoDialog'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom kent <dialog>.showModal/close niet.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

describe('InfoDialog', () => {
  it.each(['privacy', 'cookies'] as const)('toont de datum van de %sverklaring als 14/12/2026', (tab) => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<InfoDialog tab={tab} onTab={() => {}} onClose={() => {}} onWipe={() => {}} />))
    expect(host.textContent).toContain('14/12/2026')
    expect(host.textContent).not.toContain('december 2026')
  })
})

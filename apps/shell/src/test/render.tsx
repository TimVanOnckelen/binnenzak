// Minimale render-helper voor de tests: er is geen testing-library in dit project (geen extra
// dependency, B-13).
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export interface Rendered {
  container: HTMLElement
  root: Root
  unmount: () => void
}

const mounted: Rendered[] = []

export function render(ui: ReactElement): Rendered {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(ui))
  const r: Rendered = {
    container,
    root,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
  mounted.push(r)
  return r
}

export function cleanup() {
  while (mounted.length) {
    const r = mounted.pop()!
    if (r.container.isConnected) r.unmount()
  }
}

/** Laat beloftes en IndexedDB-callbacks (fake-indexeddb gebruikt setImmediate/setTimeout) afwerken. */
export async function flush(times = 10) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
  }
}

/** Wacht tot `check` slaagt, met een bovengrens. */
export async function waitFor(check: () => void, timeoutMs = 2000) {
  const start = Date.now()
  for (;;) {
    try {
      check()
      return
    } catch (e) {
      if (Date.now() - start > timeoutMs) throw e
      await flush(1)
    }
  }
}

export function click(el: Element | null | undefined, init: MouseEventInit = {}) {
  if (!el) throw new Error('element niet gevonden')
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }))
  })
}

/** jsdom kent <dialog>.showModal/close niet overal. */
export function polyfillDialog() {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}

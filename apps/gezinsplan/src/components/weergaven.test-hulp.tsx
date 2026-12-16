import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll } from 'vitest'

/** Gedeelde hulp voor de tests van Boom en Tabel (#159): een plan renderen in een echt (jsdom) document. */
export function maakDomRender() {
  let root: Root | undefined
  let host: HTMLElement | undefined
  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    host?.remove()
  })
  return (node: React.ReactNode): HTMLElement => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(node))
    return host
  }
}

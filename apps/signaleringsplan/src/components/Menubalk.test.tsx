import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Menubalk } from './Menubalk'

/* #222: de menubalk is een disclosure met gewone knoppen, bedienbaar met het toetsenbord. */

let root: Root | undefined
let host: HTMLElement
let aantal = 0

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  aantal = 0
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
})

async function render() {
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <>
        <Menubalk
          label="Menu"
          menus={[
            { id: 'a', label: 'Eerste', inhoud: (<><button type="button" onClick={() => aantal++}>Een</button><button type="button" data-blijf-open>Twee</button></>) },
            { id: 'b', label: 'Tweede', inhoud: <button type="button">Drie</button> },
          ]}
        />
        <button type="button">Buiten</button>
      </>,
    ),
  )
}

const menuKnop = (naam: string) => [...host.querySelectorAll<HTMLButtonElement>('.menu-knop')].find((b) => b.textContent === naam)!
const toets = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))

describe('Menubalk', () => {
  it('opent en sluit met een klik, met aria-expanded en een paneel dat dicht verborgen is', async () => {
    await render()
    const knop = menuKnop('Eerste')
    expect(knop.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('#menu-a')!.classList.contains('menu-open')).toBe(false)
    await act(async () => knop.click())
    expect(knop.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('#menu-a')!.classList.contains('menu-open')).toBe(true)
    await act(async () => knop.click())
    expect(knop.getAttribute('aria-expanded')).toBe('false')
  })

  it('pijl omlaag opent en focust het eerste item; pijlen lopen rond; Escape sluit en geeft de focus terug', async () => {
    await render()
    const knop = menuKnop('Eerste')
    knop.focus()
    await toets(knop, 'ArrowDown')
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(document.activeElement?.textContent).toBe('Een')
    await toets(document.activeElement!, 'ArrowDown')
    expect(document.activeElement?.textContent).toBe('Twee')
    await toets(document.activeElement!, 'ArrowDown')
    expect(document.activeElement?.textContent).toBe('Een')
    await toets(document.activeElement!, 'End')
    expect(document.activeElement?.textContent).toBe('Twee')
    await toets(document.activeElement!, 'Escape')
    expect(knop.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(knop)
  })

  it('een item voert zijn actie uit en sluit het menu; data-blijf-open laat het open', async () => {
    await render()
    const knop = menuKnop('Eerste')
    await act(async () => knop.click())
    await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Twee')!.click())
    expect(knop.getAttribute('aria-expanded')).toBe('true')
    await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Een')!.click())
    expect(aantal).toBe(1)
    expect(knop.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(knop)
  })

  it('pijl rechts gaat naar het volgende menu; een klik buiten sluit', async () => {
    await render()
    const knop = menuKnop('Eerste')
    knop.focus()
    await toets(knop, 'ArrowRight')
    expect(document.activeElement).toBe(menuKnop('Tweede'))
    await act(async () => menuKnop('Tweede').click())
    await act(async () => void [...host.querySelectorAll('button')].find((b) => b.textContent === 'Buiten')!.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(menuKnop('Tweede').getAttribute('aria-expanded')).toBe('false')
  })
})

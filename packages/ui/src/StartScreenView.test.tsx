// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { StartScreenView, type StartScreenTexts, type StartScreenViewProps } from './index'

// #174, ADR-0007, spec startscherm §2: "Verder met je laatste plan" bestaat nooit op een gedeeld
// toestel, ook niet als de app per vergissing toch een verwijzing meegeeft. Fictieve gegevens.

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

const keys: (keyof StartScreenTexts)[] = [
  'panel', 'label', 'heading', 'intro', 'back', 'title', 'handoffGone', 'handoffRemoved', 'handoffRemoveFailed',
  'handoffRemove', 'continueFailed', 'choices', 'continue', 'newPlan', 'open', 'example', 'recent', 'clearList',
  'badgeTabOnly', 'badgeDevice', 'badgeSharedStatus', 'badgeNotSaved', 'badgeTitle', 'rulesTitle', 'storageSentence',
]
const texts = { ...Object.fromEntries(keys.map((k) => [k, `[${k}]`])), rules: ['[regel]'] } as StartScreenTexts
const DETAIL = 'Gezin Fictief, gisteren 10:00'

function show(props: Partial<StartScreenViewProps>) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  const noop = () => {}
  act(() =>
    root!.render(
      <StartScreenView
        shared={false}
        texts={texts}
        last={null}
        onNew={noop}
        onOpen={noop}
        onExample={noop}
        onContinue={noop}
        onClearList={noop}
        {...props}
      />,
    ),
  )
  return host
}

describe('StartScreenView op een gedeeld toestel', () => {
  it('toont het laatste plan op een persoonlijk toestel', () => {
    const el = show({ shared: false, last: { detail: DETAIL } })
    expect(el.textContent).toContain('[continue]')
    expect(el.textContent).toContain(DETAIL)
  })

  it('zet het laatste plan nooit in de DOM als het toestel gedeeld is, ook niet als de app het meegeeft', () => {
    const el = show({ shared: true, last: { detail: DETAIL } })
    expect(el.innerHTML).not.toContain('Gezin Fictief')
    expect(el.textContent).not.toContain('[continue]')
    expect(el.textContent).not.toContain('[clearList]')
    expect(el.textContent).toContain('[newPlan]')
    expect(el.textContent).toContain('[regel]')
  })
})

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { StorageBadge, type StorageBadgeProps } from './StorageBadge'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
afterEach(() => act(() => root?.unmount()))

function render(props: Partial<StorageBadgeProps> = {}) {
  const host = document.createElement('div')
  root = createRoot(host)
  const all: StorageBadgeProps = { savedAt: null, saveError: null, autosaveOff: false, fileName: null, onClick: () => {}, ...props }
  act(() => root!.render(<StorageBadge {...all} />))
  return host.querySelector('button')!
}

describe('StorageBadge (#11)', () => {
  it('toont waar het plan staat en wanneer het bewaard werd, als tekst', () => {
    const b = render({ savedAt: new Date(2026, 11, 14, 14, 32) })
    expect(b.textContent).toContain('Op dit toestel')
    expect(b.textContent).toContain('bewaard om 14:32')
    expect(b.dataset.state).toBe('ok')
  })

  it('toont de bestandsnaam als het plan ook aan een bestand gekoppeld is', () => {
    expect(render({ fileName: 'Sam-gezinsplan.binnenzak' }).textContent).toContain('Ook als bestand: Sam-gezinsplan.binnenzak')
  })

  it('een fout en een uitgeschakelde autosave staan er in woorden, niet alleen in kleur (WCAG 1.4.1)', () => {
    expect(render({ saveError: 'QuotaExceededError', savedAt: new Date() }).textContent).toContain('bewaren mislukt')
    act(() => root?.unmount())
    const off = render({ autosaveOff: true })
    expect(off.textContent).toContain('automatisch bewaren staat uit')
    expect(off.dataset.state).toBe('off')
  })

  it('is een gewone knop: bedienbaar met het toetsenbord, zonder eigen live region', () => {
    const onClick = vi.fn()
    const b = render({ onClick })
    expect(b.getAttribute('type')).toBe('button')
    expect(b.hasAttribute('aria-live')).toBe(false)
    expect(b.getAttribute('role')).toBeNull()
    act(() => b.click())
    expect(onClick).toHaveBeenCalled()
  })
})

describe('StorageBadge in de modus gedeeld toestel (#13)', () => {
  it('zegt "Alleen in dit tabblad" en nooit "bewaard om" of "Op dit toestel"', () => {
    const b = render({ shared: true, savedAt: new Date(2026, 11, 14, 14, 32) })
    expect(b.textContent).toContain('Alleen in dit tabblad')
    expect(b.textContent).toContain('wordt gewist bij afmelden')
    expect(b.textContent).not.toContain('bewaard om')
    expect(b.textContent).not.toContain('Op dit toestel')
    expect(b.dataset.state).toBe('shared')
  })
})

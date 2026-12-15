import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_ACTIVITY_EVENTS, watchIdle } from './idleWatch'

// #106, shell.md §4.5, B-46: dezelfde bedrading van de inactiviteitstimer voor elke pagina.
const MIN = 60_000

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup() {
  const win = new EventTarget()
  const doc = new EventTarget()
  const onWarn = vi.fn()
  const onResume = vi.fn()
  const onExpire = vi.fn()
  const watch = watchIdle({
    timeoutMs: 15 * MIN,
    onWarn,
    onResume,
    onExpire,
    now: () => Date.now(),
    win: win as unknown as Window,
    doc: doc as unknown as Document,
  })
  return { win, doc, watch, onWarn, onResume, onExpire }
}

describe('watchIdle', () => {
  it('waarschuwt na 14 minuten en wist na 15 minuten zonder activiteit', async () => {
    const { onWarn, onExpire, watch } = setup()
    await vi.advanceTimersByTimeAsync(14 * MIN - 1_000)
    expect(onWarn).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(onWarn).toHaveBeenCalledWith(60_000)
    expect(onExpire).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(MIN)
    expect(onExpire).toHaveBeenCalledTimes(1)
    watch.stop()
  })

  it('activiteit op het eigen venster verlengt; mousemove niet', async () => {
    const { win, onExpire, watch } = setup()
    await vi.advanceTimersByTimeAsync(10 * MIN)
    win.dispatchEvent(new Event('mousemove'))
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(onExpire).toHaveBeenCalledTimes(1)
    watch.stop()
    const second = setup()
    await vi.advanceTimersByTimeAsync(10 * MIN)
    second.win.dispatchEvent(new Event('keydown'))
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(second.onExpire).not.toHaveBeenCalled()
    second.watch.stop()
  })

  it('extend sluit de waarschuwing en begint opnieuw', async () => {
    const { onResume, onExpire, watch } = setup()
    await vi.advanceTimersByTimeAsync(14 * MIN)
    watch.extend()
    expect(onResume).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(14 * MIN + 59_000)
    expect(onExpire).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(onExpire).toHaveBeenCalledTimes(1)
    watch.stop()
  })

  it('stop haalt alle listeners weg en wist daarna nooit meer', async () => {
    const win = new EventTarget()
    const doc = new EventTarget()
    const add = vi.spyOn(win, 'addEventListener')
    const remove = vi.spyOn(win, 'removeEventListener')
    const onExpire = vi.fn()
    const watch = watchIdle({
      timeoutMs: 15 * MIN,
      onWarn: () => {},
      onResume: () => {},
      onExpire,
      win: win as unknown as Window,
      doc: doc as unknown as Document,
    })
    expect(add).toHaveBeenCalledTimes(IDLE_ACTIVITY_EVENTS.length + 2)
    watch.stop()
    expect(remove).toHaveBeenCalledTimes(IDLE_ACTIVITY_EVENTS.length + 2)
    await vi.advanceTimersByTimeAsync(60 * MIN)
    expect(onExpire).not.toHaveBeenCalled()
  })
})

import { describe, expect, it, vi } from 'vitest'
import { createIdleTimer, warningLeadMs } from './idleTimer'

const MIN = 60_000

function setup(timeoutMs = 15 * MIN) {
  const clock = { t: 1_000_000 }
  const onWarn = vi.fn()
  const onExpire = vi.fn()
  const onResume = vi.fn()
  const timer = createIdleTimer({ timeoutMs, now: () => clock.t, onWarn, onExpire, onResume })
  const at = (ms: number) => {
    clock.t = 1_000_000 + ms
    timer.check()
  }
  return { clock, timer, onWarn, onExpire, onResume, at }
}

describe('warningLeadMs', () => {
  it('60 s bij de standaard, minstens 20 s bij een korte timeout (WCAG 2.2.1)', () => {
    expect(warningLeadMs(15 * MIN)).toBe(60_000)
    expect(warningLeadMs(3 * MIN)).toBe(60_000)
    expect(warningLeadMs(2 * MIN)).toBe(40_000)
    expect(warningLeadMs(1 * MIN)).toBe(20_000)
  })
})

describe('createIdleTimer (#13)', () => {
  it('waarschuwt op T-60 s en wist op T', () => {
    const { at, onWarn, onExpire, timer } = setup()
    at(14 * MIN - 1)
    expect(onWarn).not.toHaveBeenCalled()
    at(14 * MIN)
    expect(onWarn).toHaveBeenCalledTimes(1)
    expect(onWarn).toHaveBeenCalledWith(60_000)
    expect(timer.state()).toBe('warning')
    at(14 * MIN + 30_000)
    expect(onWarn).toHaveBeenCalledTimes(1)
    at(15 * MIN)
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(timer.state()).toBe('expired')
  })

  it('activiteit zet de timer terug', () => {
    const { at, onWarn, timer } = setup()
    at(10 * MIN)
    timer.activity()
    at(20 * MIN)
    expect(onWarn).not.toHaveBeenCalled()
    at(24 * MIN)
    expect(onWarn).toHaveBeenCalledTimes(1)
  })

  it('tijdens de waarschuwing telt alleen "verder", gewone activiteit niet', () => {
    const { at, onExpire, onResume, timer } = setup()
    at(14 * MIN)
    timer.activity()
    at(15 * MIN)
    expect(onExpire).toHaveBeenCalledTimes(1)

    const b = setup()
    b.at(14 * MIN)
    b.timer.extend()
    expect(b.onResume).toHaveBeenCalledTimes(1)
    expect(b.timer.state()).toBe('active')
    b.at(15 * MIN)
    expect(b.onExpire).not.toHaveBeenCalled()
    b.at(28 * MIN)
    expect(b.onWarn).toHaveBeenCalledTimes(2)
    expect(onResume).not.toHaveBeenCalled()
  })

  it('een deadline die al voorbij is (tabblad op de achtergrond, laptop dicht): meteen wissen, zonder waarschuwing', () => {
    const { at, onWarn, onExpire } = setup()
    at(40 * MIN)
    expect(onWarn).not.toHaveBeenCalled()
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('wist maar één keer, en na het wissen telt niets meer', () => {
    const { at, onExpire, timer } = setup()
    at(15 * MIN)
    timer.activity()
    timer.extend()
    at(31 * MIN)
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(timer.state()).toBe('expired')
  })

  it('bij 1 minuut timeout komt de waarschuwing 20 s vooraf', () => {
    const { at, onWarn } = setup(1 * MIN)
    at(39_999)
    expect(onWarn).not.toHaveBeenCalled()
    at(40_000)
    expect(onWarn).toHaveBeenCalledWith(20_000)
  })

  it('nextCheckInMs wijst naar het volgende moment, en nooit verder dan 15 s', () => {
    const { clock, timer } = setup()
    expect(timer.nextCheckInMs()).toBe(15_000)
    clock.t = 1_000_000 + 14 * MIN - 2_000
    expect(timer.nextCheckInMs()).toBe(2_000)
    clock.t = 1_000_000 + 14 * MIN
    timer.check()
    expect(timer.nextCheckInMs()).toBe(15_000)
    clock.t = 1_000_000 + 15 * MIN - 500
    expect(timer.nextCheckInMs()).toBe(500)
  })

  it('stop: daarna gebeurt er niets meer', () => {
    const { at, onExpire, timer } = setup()
    timer.stop()
    at(60 * MIN)
    expect(onExpire).not.toHaveBeenCalled()
  })

  it('weigert een ongeldige timeout', () => {
    expect(() => createIdleTimer({ timeoutMs: 0, now: () => 0, onWarn() {}, onExpire() {} })).toThrow(RangeError)
    expect(() => createIdleTimer({ timeoutMs: Number.NaN, now: () => 0, onWarn() {}, onExpire() {} })).toThrow(RangeError)
  })
})

describe('na een slaapstand (geen tick tussendoor)', () => {
  it('een toets na de deadline verlengt niet, maar wist', () => {
    const { clock, timer, onExpire } = setup()
    clock.t = 1_000_000 + 2 * 60 * MIN // twee uur later, zonder check()
    timer.activity()
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(timer.state()).toBe('expired')
  })
  it('een toets in de waarschuwingsperiode toont de waarschuwing in plaats van te verlengen', () => {
    const { clock, timer, onWarn, onExpire } = setup()
    clock.t = 1_000_000 + 15 * MIN - 30_000
    timer.activity()
    expect(onWarn).toHaveBeenCalledTimes(1)
    expect(onExpire).not.toHaveBeenCalled()
    expect(timer.state()).toBe('warning')
  })
  it('"Ik werk verder" na de deadline wist toch', () => {
    const { clock, timer, onExpire } = setup()
    clock.t = 1_000_000 + 15 * MIN - 30_000
    timer.check()
    clock.t = 1_000_000 + 20 * MIN
    timer.extend()
    expect(onExpire).toHaveBeenCalledTimes(1)
  })
})

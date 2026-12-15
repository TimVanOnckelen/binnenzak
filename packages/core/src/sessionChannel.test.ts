import { describe, expect, it, vi } from 'vitest'
import {
  SESSION_CHANNEL,
  SESSION_MSG_ENDED,
  SESSION_MSG_SHARED,
  isSessionEndedMessage,
  isSharedModeMessage,
  postSessionMessage,
  type SessionChannel,
} from './sessionChannel'

// #106: Gezinsplan en de shell delen het kanaal en de parser (ADR-0007, B-01).
describe('sessiekanaal', () => {
  it('houdt de bestaande naam en berichttypes (een al open oud tabblad luistert nog)', () => {
    expect(SESSION_CHANNEL).toBe('gezinsplan-sessie')
    expect(SESSION_MSG_ENDED).toBe('beeindigd')
    expect(SESSION_MSG_SHARED).toBe('gedeeld')
  })

  it('aanvaardt alleen exact het verwachte bericht', () => {
    expect(isSharedModeMessage({ type: 'gedeeld' })).toBe(true)
    expect(isSessionEndedMessage({ type: 'beeindigd' })).toBe(true)
    for (const bad of [
      { type: 'gedeeld', x: 1 },
      { type: 'Gedeeld' },
      'gedeeld',
      null,
      undefined,
      [],
      ['gedeeld'],
      Object.create({ type: 'gedeeld' }),
      { type: 'beeindigd' },
    ]) {
      expect(isSharedModeMessage(bad)).toBe(false)
    }
    expect(isSessionEndedMessage({ type: 'gedeeld' })).toBe(false)
  })

  it('postSessionMessage stuurt alleen het type en sluit het kanaal, ook als posten gooit', () => {
    const channel: SessionChannel = { onmessage: null, postMessage: vi.fn(), close: vi.fn() }
    postSessionMessage(SESSION_MSG_SHARED, () => channel)
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'gedeeld' })
    expect(channel.close).toHaveBeenCalledTimes(1)
    const failing: SessionChannel = {
      onmessage: null,
      postMessage: () => {
        throw new Error('x')
      },
      close: vi.fn(),
    }
    expect(() => postSessionMessage(SESSION_MSG_ENDED, () => failing)).not.toThrow()
    expect(failing.close).toHaveBeenCalledTimes(1)
    expect(() =>
      postSessionMessage(SESSION_MSG_ENDED, () => {
        throw new Error('geen kanaal')
      }),
    ).not.toThrow()
  })
})

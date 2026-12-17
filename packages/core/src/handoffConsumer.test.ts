// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { HANDOFF_KEY } from './handoff'
import { createHandoffConsumer } from './handoffConsumer'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
afterEach(() => sessionStorage.clear())

describe('createHandoffConsumer', () => {
  it('leest de overdracht één keer en verwijdert de sleutel', () => {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ app: 'testapp', key: ID }))
    const consume = createHandoffConsumer('testapp')
    expect(consume('personal')).toBe(ID)
    expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull()
    // Een tweede aanroep (StrictMode) geeft hetzelfde terug.
    expect(consume('personal')).toBe(ID)
  })

  it('geeft niets voor een andere app of op een gedeeld toestel', () => {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ app: 'andere', key: ID }))
    expect(createHandoffConsumer('testapp')('personal')).toBeNull()
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ app: 'testapp', key: ID }))
    expect(createHandoffConsumer('testapp')('shared')).toBeNull()
    expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull()
  })
})

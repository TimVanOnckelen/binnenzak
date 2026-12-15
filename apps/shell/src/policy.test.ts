import { describe, expect, it } from 'vitest'
import { RECENT_DATABASE } from '@binnenzak/core'
import { readShellPolicy, shellWipeDeps } from './policy'

// #106: de shell volgt exact de regel van Gezinsplan (ADR-0007), via core.
describe('readShellPolicy', () => {
  it('zonder config: personal; met een gedeelde config: shared', () => {
    expect(readShellPolicy(null, false).mode).toBe('personal')
    expect(readShellPolicy({ deviceMode: 'shared', idleTimeoutMinutes: 15 }, false).mode).toBe('shared')
  })

  it('de build van deze repo heeft geen config.json: personal', () => {
    expect(readShellPolicy().mode).toBe('personal')
  })

  it('een kapotte waarde of een markering van de licentie: shared (fail closed)', () => {
    expect(readShellPolicy({ deviceMode: 'gedeeld' }, false).mode).toBe('shared')
    expect(readShellPolicy(null, true).mode).toBe('shared')
  })
})

describe('shellWipeDeps', () => {
  it('kent de databases van elke app en de recente lijst; sessionStorage alleen op vraag', () => {
    const zonder = shellWipeDeps(false)
    expect(zonder.knownDatabases).toEqual(expect.arrayContaining(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', RECENT_DATABASE]))
    expect(zonder.sessionStorage).toBeUndefined()
    expect(zonder.localStorage).toBeTypeOf('function')
    expect(shellWipeDeps(true).sessionStorage).toBeTypeOf('function')
  })
})

import { describe, expect, it, vi } from 'vitest'
import { SW_PAD, SW_SCOPE, lopendeWorkerRegistratie, registreerWorker } from './serviceWorker'

// #108, ADR-0017, shell.md §7: één worker op /sw.js met scope /, alleen in `personal`. In `shared`
// nooit (§7.4). Een fout breekt de app niet en logt alleen een foutnaam uit de allowlist.

const nepContainer = (register = vi.fn(async () => ({}))) => ({ register })

describe('registreerWorker', () => {
  it('personal: registreert /sw.js met scope /', async () => {
    const sw = nepContainer()
    expect(await registreerWorker({ mode: 'personal', serviceWorker: sw })).toBe(true)
    expect(sw.register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
    expect(SW_PAD).toBe('/sw.js')
    expect(SW_SCOPE).toBe('/')
  })

  it('shared: registreert nooit', async () => {
    const sw = nepContainer()
    expect(await registreerWorker({ mode: 'shared', serviceWorker: sw })).toBe(false)
    expect(sw.register).not.toHaveBeenCalled()
  })

  it('een onbekende modus telt als shared (fail closed)', async () => {
    const sw = nepContainer()
    expect(await registreerWorker({ mode: 'Personal' as never, serviceWorker: sw })).toBe(false)
    expect(sw.register).not.toHaveBeenCalled()
  })

  it('zonder serviceWorker (oude browser, onveilige context): niets', async () => {
    expect(await registreerWorker({ mode: 'personal', serviceWorker: undefined })).toBe(false)
  })

  it('een fout wordt stil opgevangen en logt alleen een veilige foutnaam, nooit de boodschap', async () => {
    const log = vi.fn()
    const fout = Object.assign(new Error('Sam Peeters https://app.binnenzak.be/sw.js 404'), { name: 'SecurityError' })
    const sw = nepContainer(vi.fn(async () => Promise.reject(fout)))
    expect(await registreerWorker({ mode: 'personal', serviceWorker: sw, log })).toBe(false)
    expect(log).toHaveBeenCalledWith('SecurityError')
    expect(JSON.stringify(log.mock.calls)).not.toContain('Sam')
  })

  it('een fout met een vreemde naam logt "onbekende fout"', async () => {
    const log = vi.fn()
    const sw = nepContainer(vi.fn(async () => Promise.reject({ name: 'Sam Peeters <x>' })))
    await registreerWorker({ mode: 'personal', serviceWorker: sw, log })
    expect(log).toHaveBeenCalledWith('onbekende fout')
  })

  it('een register die synchroon gooit, breekt niets', async () => {
    const log = vi.fn()
    const sw = { register: () => { throw new TypeError('x') } }
    expect(await registreerWorker({ mode: 'personal', serviceWorker: sw, log })).toBe(false)
    expect(log).toHaveBeenCalledWith('TypeError')
  })

  // Review #108: de modus kan tijdens de registratie `shared` worden (een gecachete token, een ander
  // tabblad). Dan mag de worker niet blijven staan (shell.md §7.4, ADR-0007).
  it('magNog false na register(): de nieuwe registratie wordt meteen opgeheven', async () => {
    const unregister = vi.fn(async () => true)
    const sw = nepContainer(vi.fn(async () => ({ unregister })))
    expect(await registreerWorker({ mode: 'personal', serviceWorker: sw, magNog: () => false })).toBe(false)
    expect(unregister).toHaveBeenCalledTimes(1)
  })

  it('magNog die gooit, telt als false (fail closed)', async () => {
    const unregister = vi.fn(async () => true)
    const sw = nepContainer(vi.fn(async () => ({ unregister })))
    const magNog = () => {
      throw new Error('x')
    }
    expect(await registreerWorker({ mode: 'personal', serviceWorker: sw, magNog, log: () => {} })).toBe(false)
    expect(unregister).toHaveBeenCalledTimes(1)
  })

  it('magNog true: de registratie blijft', async () => {
    const unregister = vi.fn(async () => true)
    const sw = nepContainer(vi.fn(async () => ({ unregister })))
    expect(await registreerWorker({ mode: 'personal', serviceWorker: sw, magNog: () => true })).toBe(true)
    expect(unregister).not.toHaveBeenCalled()
  })

  it('lopendeWorkerRegistratie wacht tot een lopende registratie afgerond is, en gooit nooit', async () => {
    let klaar!: (v: object) => void
    const sw = nepContainer(vi.fn(() => new Promise<object>((r) => (klaar = r))))
    const reg = registreerWorker({ mode: 'personal', serviceWorker: sw })
    let gewacht = false
    const wacht = lopendeWorkerRegistratie().then(() => (gewacht = true))
    await new Promise((r) => setTimeout(r, 0))
    expect(gewacht).toBe(false)
    klaar({})
    await wacht
    expect(await reg).toBe(true)

    const fout = nepContainer(vi.fn(async () => Promise.reject(new TypeError('x'))))
    void registreerWorker({ mode: 'personal', serviceWorker: fout, log: () => {} })
    await expect(lopendeWorkerRegistratie()).resolves.toBeUndefined()
  })
})

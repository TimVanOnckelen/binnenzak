import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DEVICE_POLICY,
  DeviceConfigError,
  LICENSE_SHARED_KEY,
  needsSharedEscalation,
  policyWithLicense,
  readBuildPolicy,
  readLicenseShared,
  parseDeviceConfig,
  resolveDevicePolicy,
  type DevicePolicy,
} from './devicePolicy'

// #13, ADR-0007, B-01: de organisatie legt de modus op. Een tikfout of een ongeldige waarde
// mag nooit stil `personal` worden, en `shared` wint altijd van elke andere bron.

const fout = (input: unknown) => {
  try {
    parseDeviceConfig(input)
  } catch (error) {
    expect(error).toBeInstanceOf(DeviceConfigError)
    return error as DeviceConfigError
  }
  throw new Error('verwachtte een DeviceConfigError')
}

describe('parseDeviceConfig', () => {
  it('leest een geldige gedeelde config', () => {
    expect(parseDeviceConfig({ deviceMode: 'shared', idleTimeoutMinutes: 30 })).toEqual({
      mode: 'shared',
      idleTimeoutMs: 30 * 60_000,
      source: 'organisatie-config',
    })
  })

  it('neemt 15 minuten als standaard, en laat $comment toe', () => {
    expect(parseDeviceConfig({ $comment: 'pc in de leefgroep', deviceMode: 'shared' })).toEqual({
      mode: 'shared',
      idleTimeoutMs: 15 * 60_000,
      source: 'organisatie-config',
    })
  })

  it('leest een uitdrukkelijke personal-config', () => {
    expect(parseDeviceConfig({ deviceMode: 'personal' }).mode).toBe('personal')
    expect(parseDeviceConfig({ deviceMode: 'personal' }).source).toBe('organisatie-config')
  })

  it('zonder config: personal met 15 minuten, bron default', () => {
    expect(parseDeviceConfig(undefined)).toEqual({ mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' })
    expect(DEFAULT_DEVICE_POLICY).toEqual({ mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' })
  })

  it('aanvaardt de grenzen 1 en 120', () => {
    expect(parseDeviceConfig({ deviceMode: 'shared', idleTimeoutMinutes: 1 }).idleTimeoutMs).toBe(60_000)
    expect(parseDeviceConfig({ deviceMode: 'shared', idleTimeoutMinutes: 120 }).idleTimeoutMs).toBe(120 * 60_000)
  })

  it.each([
    ['"Shared" (hoofdletter)', { deviceMode: 'Shared' }, 'ongeldige-modus'],
    ['een getal als modus', { deviceMode: 1 }, 'ongeldige-modus'],
    ['geen modus', { idleTimeoutMinutes: 15 }, 'ontbrekende-modus'],
    ['timeout 0', { deviceMode: 'shared', idleTimeoutMinutes: 0 }, 'ongeldige-timeout'],
    ['timeout 121', { deviceMode: 'shared', idleTimeoutMinutes: 121 }, 'ongeldige-timeout'],
    ['timeout 1.5', { deviceMode: 'shared', idleTimeoutMinutes: 1.5 }, 'ongeldige-timeout'],
    ['timeout als tekst', { deviceMode: 'shared', idleTimeoutMinutes: '15' }, 'ongeldige-timeout'],
    ['timeout NaN', { deviceMode: 'shared', idleTimeoutMinutes: Number.NaN }, 'ongeldige-timeout'],
    ['timeout Infinity', { deviceMode: 'shared', idleTimeoutMinutes: Infinity }, 'ongeldige-timeout'],
    ['tikfout devicemode', { devicemode: 'shared' }, 'onbekend-veld'],
    ['een extra veld', { deviceMode: 'shared', extra: true }, 'onbekend-veld'],
    ['__proto__ als veld', JSON.parse('{"deviceMode":"shared","__proto__":{"x":1}}'), 'onbekend-veld'],
    ['$comment geen tekst', { deviceMode: 'shared', $comment: 3 }, 'ongeldig-commentaar'],
    ['null', null, 'geen-object'],
    ['een array', [{ deviceMode: 'shared' }], 'geen-object'],
    ['een tekst', 'shared', 'geen-object'],
    ['een getal', 42, 'geen-object'],
  ])('weigert %s', (_naam, input, code) => {
    expect(fout(input).code).toBe(code)
  })

  it('zet nooit een waarde uit de config in de boodschap, en een vreemde veldnaam evenmin', () => {
    const e = fout({ deviceMode: 'shared', 'Sam Peeters <script>': 1 })
    expect(e.message).not.toContain('Sam')
    expect(e.message).not.toContain('<script>')
    expect(fout({ deviceMode: 'Geheim' }).message).not.toContain('Geheim')
  })

  it('noemt een gewone veldnaam wel, zodat IT een tikfout vindt', () => {
    expect(fout({ devicemode: 'shared' }).message).toContain('devicemode')
  })
})

describe('resolveDevicePolicy: shared wint altijd', () => {
  const personal: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'organisatie-config' }
  const shared: DevicePolicy = { mode: 'shared', idleTimeoutMs: 5 * 60_000, source: 'organisatie-config' }

  it.each([
    ['geen bronnen', {}, 'personal', 'default'],
    ['build personal', { build: personal }, 'personal', 'organisatie-config'],
    ['build shared', { build: shared }, 'shared', 'organisatie-config'],
    ['token personal', { token: { deviceMode: 'personal' as const } }, 'personal', 'default'],
    ['token shared', { token: { deviceMode: 'shared' as const } }, 'shared', 'licentie'],
    ['token zonder claim', { token: {} }, 'personal', 'default'],
    ['build personal, token shared', { build: personal, token: { deviceMode: 'shared' as const } }, 'shared', 'licentie'],
    ['build shared, token personal', { build: shared, token: { deviceMode: 'personal' as const } }, 'shared', 'organisatie-config'],
    ['build shared, token shared', { build: shared, token: { deviceMode: 'shared' as const } }, 'shared', 'organisatie-config'],
    ['build personal, token personal', { build: personal, token: { deviceMode: 'personal' as const } }, 'personal', 'organisatie-config'],
  ])('%s', (_naam, bronnen, mode, source) => {
    const p = resolveDevicePolicy(bronnen)
    expect(p.mode).toBe(mode)
    expect(p.source).toBe(source)
  })

  it('houdt de timeout van de organisatie aan als die shared oplegt', () => {
    expect(resolveDevicePolicy({ build: shared, token: { deviceMode: 'shared' } }).idleTimeoutMs).toBe(5 * 60_000)
  })

  it('een token die shared oplegt bij een personal-build krijgt de standaard van 15 minuten', () => {
    expect(resolveDevicePolicy({ build: personal, token: { deviceMode: 'shared' } }).idleTimeoutMs).toBe(15 * 60_000)
  })

  it('een onbekende claim in de token valt veilig terug op shared (fail closed)', () => {
    const p = resolveDevicePolicy({ build: personal, token: { deviceMode: 'gedeeld' as unknown as 'shared' } })
    expect(p.mode).toBe('shared')
    expect(p.source).toBe('licentie')
  })

  it('een build-policy die zelf ongeldig is, valt veilig terug op shared', () => {
    const kapot = { mode: 'Shared', idleTimeoutMs: -1, source: 'organisatie-config' } as unknown as DevicePolicy
    const p = resolveDevicePolicy({ build: kapot })
    expect(p.mode).toBe('shared')
    expect(p.idleTimeoutMs).toBe(15 * 60_000)
  })
})

describe('readBuildPolicy en readLicenseShared (#106, gedeeld door shell en apps)', () => {
  it('zonder config: personal; met een gedeelde config: shared', () => {
    expect(readBuildPolicy(null, false).mode).toBe('personal')
    expect(readBuildPolicy({ deviceMode: 'shared', idleTimeoutMinutes: 5 }, false)).toEqual({
      mode: 'shared',
      idleTimeoutMs: 300_000,
      source: 'organisatie-config',
    })
  })

  it('een kapotte waarde in de bundle: fail closed naar shared', () => {
    expect(readBuildPolicy({ deviceMode: 'gedeeld' }, false).mode).toBe('shared')
    expect(readBuildPolicy('shared', false).mode).toBe('shared')
  })

  it('een markering van de licentie maakt een personal build shared, nooit omgekeerd', () => {
    expect(readBuildPolicy(null, true)).toMatchObject({ mode: 'shared', source: 'licentie' })
    expect(readBuildPolicy({ deviceMode: 'shared', idleTimeoutMinutes: 5 }, true).idleTimeoutMs).toBe(300_000)
  })

  it('readLicenseShared: elke waarde telt, een opslag die gooit niet', () => {
    expect(readLicenseShared({ getItem: (k) => (k === LICENSE_SHARED_KEY ? 'x' : null) })).toBe(true)
    expect(readLicenseShared({ getItem: () => null })).toBe(false)
    expect(readLicenseShared({ getItem: () => { throw new Error('geblokkeerd') } })).toBe(false)
    expect(readLicenseShared(undefined)).toBe(false)
  })
})

// Gedeeld door Gezinsplan en de shell (#107): een geldige token met `shared` escaleert overal op
// dezelfde manier (ADR-0007, shell.md §4.5: shared wint altijd).
describe('policyWithLicense en needsSharedEscalation', () => {
  const PERSONAL: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  const SHARED: DevicePolicy = { mode: 'shared', idleTimeoutMs: 15 * 60_000, source: 'organisatie-config' }

  it('shared van de token wint; personal van de token maakt niets losser', () => {
    expect(policyWithLicense(PERSONAL, 'shared')).toMatchObject({ mode: 'shared', source: 'licentie' })
    expect(policyWithLicense(PERSONAL, 'personal').mode).toBe('personal')
    expect(policyWithLicense(PERSONAL, null).mode).toBe('personal')
    expect(policyWithLicense(SHARED, 'personal')).toEqual(SHARED)
  })

  it('escaleert alleen van personal naar shared', () => {
    expect(needsSharedEscalation(PERSONAL, 'shared')).toBe(true)
    expect(needsSharedEscalation(PERSONAL, 'personal')).toBe(false)
    expect(needsSharedEscalation(PERSONAL, null)).toBe(false)
    expect(needsSharedEscalation(SHARED, 'shared')).toBe(false)
  })
})

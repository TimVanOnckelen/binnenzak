import { afterEach, describe, expect, it, vi } from 'vitest'
import { CryptoError } from './errors'
import { deriveKek, evaluatePrf, prfSupport, registerPasskey, unwrapDek, wrapNewDek } from './passkey'
import { cancellingAuthenticator, fakeAuthenticator } from './passkey.testkit'
import { decryptRecord, encryptRecord } from './recordCrypto'

// Spec versleuteling.md §3.4 en §8.1 punten 9 en 10 (de bouwstenen; de stromen staan in
// packages/connectors/src/encrypted.passkey.test.ts).

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    if (e instanceof CryptoError) return e.code
    throw e
  }
  return 'geen fout'
}

afterEach(() => vi.restoreAllMocks())

describe('passkey: registreren en PRF', () => {
  it('registreren met PRF bij create geeft de uitvoer; zonder, volgt evaluatePrf met dezelfde uitvoer', async () => {
    const a = fakeAuthenticator({ prfOnCreate: true })
    const reg = await registerPasskey(a.env, 'Gezinsplan op dit toestel')
    expect(reg.prf).toHaveLength(32)
    expect(reg.credentialId).toMatch(/^[A-Za-z0-9_-]+$/)
    const again = await evaluatePrf(a.env, reg.credentialId, reg.prfSalt)
    expect(again).toEqual(reg.prf)

    const b = fakeAuthenticator({ prfOnCreate: false })
    const regB = await registerPasskey(b.env, 'Gezinsplan op dit toestel')
    expect(regB.prf).toBeNull()
    expect(await evaluatePrf(b.env, regB.credentialId, regB.prfSalt)).toHaveLength(32)
  })

  it('de opties volgen §3.4: geen naam van de gebruiker, userVerification required, attestation none', async () => {
    const a = fakeAuthenticator({ prfOnCreate: true })
    const create = vi.spyOn(a.env.credentials, 'create')
    await registerPasskey(a.env, 'Gezinsplan op dit toestel')
    const pk = create.mock.calls[0][0]!.publicKey!
    expect(pk.rp).toEqual({ name: 'binnenzak' })
    expect(pk.user.name).toBe('Gezinsplan op dit toestel')
    expect(pk.user.displayName).toBe('Gezinsplan op dit toestel')
    expect((pk.user.id as Uint8Array).byteLength).toBe(16)
    expect(pk.authenticatorSelection).toEqual({ userVerification: 'required', residentKey: 'preferred' })
    expect(pk.attestation).toBe('none')
    expect(pk.pubKeyCredParams.map((p) => p.alg)).toEqual([-7, -257])
    expect((pk.extensions as { prf: { eval: { first: Uint8Array } } }).prf.eval.first.byteLength).toBe(32)
  })

  it('test 10: geen PRF (enabled false): prf-niet-beschikbaar, en de wees-passkey wordt gemeld', async () => {
    const a = fakeAuthenticator({ prfEnabled: false })
    expect(await codeOf(registerPasskey(a.env, 'x'))).toBe('prf-niet-beschikbaar')
    expect(a.calls.signal).toBe(1)
  })

  it('test 10: getClientCapabilities zegt nee: false; zegt niets: null; geen WebAuthn: false', async () => {
    expect(await prfSupport(fakeAuthenticator({ capabilities: { 'extension:prf': false } }).env)).toBe(false)
    expect(await prfSupport(fakeAuthenticator({ capabilities: { 'extension:prf': true } }).env)).toBe(true)
    expect(await prfSupport(fakeAuthenticator({ capabilities: {} }).env)).toBeNull()
    expect(await prfSupport(fakeAuthenticator().env)).toBeNull()
    expect(await prfSupport(null)).toBe(false)
  })

  it('annuleren (NotAllowedError) geeft passkey-geannuleerd, zonder de boodschap van de browser', async () => {
    const env = cancellingAuthenticator()
    const e = await registerPasskey(env, 'x').catch((x: unknown) => x)
    expect((e as CryptoError).code).toBe('passkey-geannuleerd')
    expect(String(e)).not.toContain('geannuleerd door')
    expect(await codeOf(evaluatePrf(env, 'AAAA', new Uint8Array(32)))).toBe('passkey-geannuleerd')
  })

  it('geen PRF-uitvoer bij get: passkey-past-niet', async () => {
    const a = fakeAuthenticator({ prfEnabled: false })
    expect(await codeOf(evaluatePrf(a.env, 'AAAA', new Uint8Array(32)))).toBe('passkey-past-niet')
  })
})

describe('passkey: KEK en omhullen', () => {
  it('dezelfde PRF-uitvoer opent de omhulde DEK; een andere geeft passkey-past-niet', async () => {
    const prf = crypto.getRandomValues(new Uint8Array(32))
    const salt = crypto.getRandomValues(new Uint8Array(32))
    const kek = await deriveKek(new Uint8Array(prf), salt, 'gezinsplan')
    expect(kek.extractable).toBe(false)
    expect(kek.usages.sort()).toEqual(['unwrapKey', 'wrapKey'])
    const { wrapped, key } = await wrapNewDek(kek)
    expect(wrapped.byteLength).toBe(40)
    expect(key.extractable).toBe(false)
    const rec = await encryptRecord(key, 'tekst', 'aad')

    const again = await unwrapDek(await deriveKek(new Uint8Array(prf), salt, 'gezinsplan'), wrapped)
    expect(await decryptRecord(again, rec, 'aad')).toBe('tekst')
    const other = await deriveKek(crypto.getRandomValues(new Uint8Array(32)), salt, 'gezinsplan')
    expect(await codeOf(unwrapDek(other, wrapped))).toBe('passkey-past-niet')
    // Een andere app (info van HKDF) is een andere KEK.
    expect(await codeOf(unwrapDek(await deriveKek(new Uint8Array(prf), salt, 'andere-app'), wrapped))).toBe('passkey-past-niet')
  })

  it('de PRF-uitvoer wordt na gebruik overschreven (best effort, §1.2 punt 6)', async () => {
    const prf = crypto.getRandomValues(new Uint8Array(32))
    await deriveKek(prf, new Uint8Array(32), 'gezinsplan')
    expect([...prf].every((b) => b === 0)).toBe(true)
  })
})

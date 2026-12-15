import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormatError, isValidEnvelope, newEnvelope, parseJsonText, readEnvelope, writeEnvelope, type Envelope } from '../envelope'
import { ajvValidate, fixture } from '../testkit'
import { fromBase64, toBase64 } from './base64'
import { CryptoError } from './errors'
import {
  FILE_ALG,
  FILE_KDF,
  MAX_ITERATIONS,
  MIN_ITERATIONS,
  PBKDF2_ITERATIONS,
  checkNewPassphrase,
  decryptEnvelope,
  encryptEnvelope,
} from './fileCrypto'

// Spec docs/specs/versleuteling.md §8.1, punten 13 tot en met 20. Alleen fictieve gegevens.

const APP = 'gezinsplan'
const ZIN = 'paars konijn fietst traag'
const MARK = 'MARKER-Geheime-Voornaam-Zoë'
/** Bekende zin van de vaste fixture (§8.1 test 19). Fictief, alleen voor de test. */
const FIXTURE_ZIN = 'binnenzak fixture zin één'

// Snelle tests: de laagste toegelaten waarde. De standaard (600.000) test één aparte test.
const FAST = { iterations: MIN_ITERATIONS }

const plainEnvelope = (): Envelope => ({
  ...newEnvelope({
    app: APP,
    schemaVersion: 2,
    id: '00000000-0000-4000-8000-0000000000a1',
    createdAt: '2026-12-14T09:00:00.000Z',
    updatedAt: '2026-12-14T10:30:00.000Z',
    payload: { familyMember: { id: '00000000-0000-4000-8000-0000000000a2', name: MARK }, aspects: [] },
  }),
  lock: { by: `${MARK}-slot`, at: '2026-12-14T10:30:00.000Z', expiresAt: '2026-12-14T11:30:00.000Z' },
  history: [{ by: `${MARK}-history`, at: '2026-12-14T10:30:00.000Z', summary: `${MARK} wijzigde iets` }],
  comments: [{
    id: '00000000-0000-4000-8000-0000000000a3',
    nodeId: '00000000-0000-4000-8000-0000000000a2',
    by: `${MARK}-comment`,
    at: '2026-12-14T10:30:00.000Z',
    text: `${MARK} opmerking over het gezin`,
    resolved: false,
  }],
  onbekendVeld: { blijft: true },
})

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p
  } catch (e) {
    return e
  }
  throw new Error('verwachtte een fout')
}
const codeOf = async (p: Promise<unknown>) => {
  const e = await caught(p)
  if (e instanceof CryptoError || e instanceof FormatError) return e.code
  throw e
}

/** Alles wat in een bestand of fout kan lekken, ook als base64 van de bytes. */
function expectNoMarker(text: string) {
  expect(text).not.toContain(MARK)
  expect(text).not.toContain('Geheime')
  const bytes = new TextEncoder().encode(MARK)
  // Base64 op elke van de 3 mogelijke uitlijningen.
  for (let i = 0; i < 3; i++) {
    const b64 = toBase64(bytes.subarray(i)).replace(/=+$/, '').slice(2, -2)
    expect(text).not.toContain(b64)
  }
}

afterEach(() => vi.restoreAllMocks())

describe('§4.2 eisen aan de zin', () => {
  it('minstens 12 tekens na NFC (B-26), in codepunten', () => {
    expect(() => checkNewPassphrase('a'.repeat(11), 'a'.repeat(11))).toThrow(new CryptoError('zin-te-kort'))
    expect(() => checkNewPassphrase('a'.repeat(12), 'a'.repeat(12))).not.toThrow()
    // 11 keer "e + combinerend accent" is na NFC 11 tekens: te kort, ook al zijn het 22 UTF-16-eenheden.
    const kort = 'é'.repeat(11)
    expect(() => checkNewPassphrase(kort, kort)).toThrow(new CryptoError('zin-te-kort'))
    // Emoji tellen als één teken.
    const emoji = '\u{1F600}'.repeat(11)
    expect(() => checkNewPassphrase(emoji, emoji)).toThrow(new CryptoError('zin-te-kort'))
  })
  it('maximaal 1024 tekens', () => {
    expect(() => checkNewPassphrase('a'.repeat(1024), 'a'.repeat(1024))).not.toThrow()
    expect(() => checkNewPassphrase('a'.repeat(1025), 'a'.repeat(1025))).toThrow(new CryptoError('zin-te-lang'))
  })
  it('twee keer verschillend getypt: zinnen-verschillen; dezelfde zin in een andere normalisatie is gelijk', () => {
    expect(() => checkNewPassphrase(`${ZIN}!`, ZIN)).toThrow(new CryptoError('zinnen-verschillen'))
    expect(() => checkNewPassphrase('café café café', 'café café café')).not.toThrow()
  })
  it('geen trim: een spatie op het einde telt mee', () => {
    expect(() => checkNewPassphrase(`${ZIN} `, ZIN)).toThrow(new CryptoError('zinnen-verschillen'))
  })
})

describe('§8.1 test 13: heen en terug', () => {
  it('versleutelen en ontsleutelen geeft dezelfde envelop terug, met onbekende velden, history, comments en lock', async () => {
    const env = plainEnvelope()
    const enc = await encryptEnvelope(env, ZIN, FAST)
    const back = await decryptEnvelope(parseJsonText(writeEnvelope(enc)), ZIN, APP)
    expect(back).toEqual(readEnvelope(parseJsonText(writeEnvelope(env)), APP))
    expect(back.encryption).toBeNull()
    expect(back.onbekendVeld).toEqual({ blijft: true })
  })

  it('het versleutelde resultaat valideert tegen het schema (Ajv) en de handgeschreven spiegel', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const value = JSON.parse(writeEnvelope(enc))
    expect(ajvValidate.envelope(value), JSON.stringify(ajvValidate.envelope.errors)).toBe(true)
    expect(isValidEnvelope(value)).toBe(true)
    expect(value.encryption).toEqual({
      alg: FILE_ALG,
      kdf: FILE_KDF,
      params: { iterations: MIN_ITERATIONS, salt: expect.any(String) },
      iv: expect.any(String),
      keyRef: null,
    })
    expect(fromBase64(value.encryption.params.salt)).toHaveLength(16)
    expect(fromBase64(value.encryption.iv)).toHaveLength(12)
    // De leesbare velden van ADR-0012 punt 2 blijven leesbaar.
    expect(value).toMatchObject({ formatVersion: 1, app: APP, schemaVersion: 2, kind: 'document', id: plainEnvelope().id })
  })

  it('standaard 600.000 iteraties (spec §2)', async () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000)
    const enc = await encryptEnvelope(plainEnvelope(), ZIN)
    expect(enc.encryption?.params.iterations).toBe(600_000)
    expect((await decryptEnvelope(enc, ZIN, APP)).id).toBe(plainEnvelope().id)
  })

  it('weigert iteraties buiten de grenzen bij het schrijven', async () => {
    expect(await codeOf(encryptEnvelope(plainEnvelope(), ZIN, { iterations: MIN_ITERATIONS - 1 }))).toBe('ongeldige-versleuteling')
    expect(await codeOf(encryptEnvelope(plainEnvelope(), ZIN, { iterations: MAX_ITERATIONS + 1 }))).toBe('ongeldige-versleuteling')
  })

  it('weigert een te korte zin, en een envelop die al versleuteld is', async () => {
    expect(await codeOf(encryptEnvelope(plainEnvelope(), 'te kort', FAST))).toBe('zin-te-kort')
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    expect(await codeOf(encryptEnvelope(enc, ZIN, FAST))).toBe('ongeldig')
  })

  it('§7 punt 4: twee keer hetzelfde versleutelen geeft een andere IV, salt en ciphertext', async () => {
    const a = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const b = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    expect(a.encryption?.iv).not.toBe(b.encryption?.iv)
    expect(a.encryption?.params.salt).not.toBe(b.encryption?.params.salt)
    expect(a.payload).not.toBe(b.payload)
  })
})

describe('§8.1 test 14: verkeerde zin en manipulatie (AAD)', () => {
  it('een verkeerde zin geeft verkeerde-zin', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    expect(await codeOf(decryptEnvelope(enc, `${ZIN}x`, APP))).toBe('verkeerde-zin')
    expect(await codeOf(decryptEnvelope(enc, '', APP))).toBe('verkeerde-zin')
  })

  it.each([
    ['schemaVersion', (e: Envelope) => ({ ...e, schemaVersion: 1 })],
    ['id', (e: Envelope) => ({ ...e, id: '00000000-0000-4000-8000-0000000000ff' })],
    ['createdAt', (e: Envelope) => ({ ...e, createdAt: '2026-12-14T09:00:01.000Z' })],
    ['updatedAt', (e: Envelope) => ({ ...e, updatedAt: '2026-12-14T10:30:01.000Z' })],
    ['kind', (e: Envelope) => ({ ...e, kind: 'template' })],
    ['iterations', (e: Envelope) => ({ ...e, encryption: { ...e.encryption!, params: { ...e.encryption!.params, iterations: (e.encryption!.params.iterations as number) + 1 } } })],
    ['salt', (e: Envelope) => ({ ...e, encryption: { ...e.encryption!, params: { ...e.encryption!.params, salt: toBase64(new Uint8Array(16)) } } })],
    ['iv', (e: Envelope) => ({ ...e, encryption: { ...e.encryption!, iv: toBase64(new Uint8Array(12)) } })],
    ['payload (één bit)', (e: Envelope) => {
      const bytes = fromBase64(e.payload)!
      bytes[0] ^= 1
      return { ...e, payload: toBase64(bytes) }
    }],
  ])('een gewijzigd %s laat het ontsleutelen falen', async (_, change) => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    expect(await codeOf(decryptEnvelope(change(enc), ZIN, APP))).toBe('verkeerde-zin')
  })

  it('een gewijzigde app is een ander bestand (andere-app), nog vóór het ontsleutelen', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    expect(await codeOf(decryptEnvelope({ ...enc, app: 'andere-app' }, ZIN, APP))).toBe('andere-app')
  })

  it('een onbekend veld naast de ciphertext valt niet onder de AAD: het bestand opent, maar het veld valt weg', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const back = await decryptEnvelope({ ...enc, nieuwVeld: 1 }, ZIN, APP)
    expect(back).not.toHaveProperty('nieuwVeld')
  })
})

describe('§8.1 test 15: vorm eerst, zonder deriveKey (DoS, §7 punt 10)', () => {
  const withEncryption = async (change: (enc: Record<string, unknown>) => Record<string, unknown>) => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    return { ...enc, encryption: change({ ...enc.encryption! }) } as unknown as Envelope
  }
  const params = (p: Record<string, unknown>) => (e: Record<string, unknown>) => ({ ...e, params: { ...(e.params as object), ...p } })

  it.each([
    ['iteraties 99.999', params({ iterations: 99_999 }), 'ongeldige-versleuteling'],
    ['iteraties 2.000.001 (B-36)', params({ iterations: 2_000_001 }), 'ongeldige-versleuteling'],
    ['iteraties ontbreken', (e: Record<string, unknown>) => ({ ...e, params: { salt: (e.params as { salt: string }).salt } }), 'ongeldige-versleuteling'],
    ['een IV van 11 bytes', (e: Record<string, unknown>) => ({ ...e, iv: toBase64(new Uint8Array(11)) }), 'ongeldige-versleuteling'],
    ['een IV van 13 bytes', (e: Record<string, unknown>) => ({ ...e, iv: toBase64(new Uint8Array(13)) }), 'ongeldige-versleuteling'],
    ['een salt van 15 bytes', params({ salt: toBase64(new Uint8Array(15)) }), 'ongeldige-versleuteling'],
    ['een salt van 2000 bytes', params({ salt: toBase64(new Uint8Array(2000)) }), 'ongeldige-versleuteling'],
    ['een salt die geen string is', params({ salt: 12 }), 'ongeldig'],
    ['onbekende alg', (e: Record<string, unknown>) => ({ ...e, alg: 'AES-CBC' }), 'onbekende-versleuteling'],
    ['kdf argon2id (gereserveerd)', (e: Record<string, unknown>) => ({ ...e, kdf: 'argon2id' }), 'onbekende-versleuteling'],
    ['kdf null (sleutel zonder zin)', (e: Record<string, unknown>) => ({ ...e, kdf: null }), 'onbekende-versleuteling'],
    ['een keyRef', (e: Record<string, unknown>) => ({ ...e, keyRef: 'organisatie' }), 'onbekende-versleuteling'],
  ])('%s', async (_, change, code) => {
    const env = await withEncryption(change)
    const spy = vi.spyOn(crypto.subtle, 'deriveKey')
    expect(await codeOf(decryptEnvelope(env, ZIN, APP))).toBe(code)
    expect(spy).not.toHaveBeenCalled()
  })

  it('B-36: de bovengrens is 2.000.000, en precies 2.000.000 wordt nog aanvaard', async () => {
    expect(MAX_ITERATIONS).toBe(2_000_000)
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, { iterations: 2_000_000 })
    expect(enc.encryption?.params).toMatchObject({ iterations: 2_000_000 })
    const spy = vi.spyOn(crypto.subtle, 'deriveKey')
    const back = await decryptEnvelope(enc, ZIN, APP)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(back.encryption).toBeNull()
    expect(back.payload).toEqual(plainEnvelope().payload)
  }, 30_000)

  it.each([
    ['ongeldige base64 in de payload', 'AAAA*AAA'],
    ['niet-canonieke base64 in de payload', 'Zh=='],
    ['een payload korter dan de tag', toBase64(new Uint8Array(15))],
  ])('%s', async (_, payload) => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const spy = vi.spyOn(crypto.subtle, 'deriveKey')
    const code = await codeOf(decryptEnvelope({ ...enc, payload }, ZIN, APP))
    // Wat het schema al weigert, is `ongeldig`; de rest `ongeldige-versleuteling`.
    expect(['ongeldig', 'ongeldige-versleuteling']).toContain(code)
    expect(spy).not.toHaveBeenCalled()
  })

  it('ADR-0012: een niet-lege history, comments of lock naast de ciphertext is ongeldig', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const spy = vi.spyOn(crypto.subtle, 'deriveKey')
    const p = plainEnvelope()
    expect(await codeOf(decryptEnvelope({ ...enc, history: p.history }, ZIN, APP))).toBe('ongeldig')
    expect(await codeOf(decryptEnvelope({ ...enc, comments: p.comments }, ZIN, APP))).toBe('ongeldig')
    expect(await codeOf(decryptEnvelope({ ...enc, lock: p.lock }, ZIN, APP))).toBe('ongeldig')
    expect(spy).not.toHaveBeenCalled()
  })

  it('een zin van meer dan 1024 tekens kan geen bestand van ons openen: verkeerde-zin zonder afleiden', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const spy = vi.spyOn(crypto.subtle, 'deriveKey')
    expect(await codeOf(decryptEnvelope(enc, 'a'.repeat(1025), APP))).toBe('verkeerde-zin')
    expect(spy).not.toHaveBeenCalled()
  })

  it('een onversleutelde envelop is geen invoer voor decryptEnvelope', async () => {
    expect(await codeOf(decryptEnvelope(plainEnvelope(), ZIN, APP))).toBe('ongeldig')
  })
})

describe('groot bestand', () => {
  it('een plan van ±10 MB versleutelt en opent (geen vastgelopen regex in de validatie)', async () => {
    const env = { ...plainEnvelope(), payload: { familyMember: { id: '00000000-0000-4000-8000-0000000000a2', name: 'x'.repeat(10_000_000) }, aspects: [] } }
    const text = writeEnvelope(await encryptEnvelope(env, ZIN, FAST))
    expect((await decryptEnvelope(parseJsonText(text), ZIN, APP)).payload).toEqual(env.payload)
  }, 30_000)
})

describe('§8.1 test 16: NFC', () => {
  it('é als één teken en als e + combinerend accent opent hetzelfde bestand', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), 'café met taart en koffie', FAST)
    expect((await decryptEnvelope(enc, 'café met taart en koffie', APP)).id).toBe(plainEnvelope().id)
  })
})

describe('§8.1 test 17: ADR-0012, niets leesbaar', () => {
  it('geen markeertekst uit payload, history, comments of lock in het bestand, ook niet in base64', async () => {
    const text = writeEnvelope(await encryptEnvelope(plainEnvelope(), ZIN, FAST))
    expectNoMarker(text)
    const value = JSON.parse(text)
    expect(value.history).toEqual([])
    expect(value.comments).toEqual([])
    expect(value.lock).toBeNull()
  })
})

describe('§8.1 test 18: niets in fouten of console', () => {
  it('fouten en console bevatten geen zin, markeertekst, salt of IV', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const salt = enc.encryption!.params.salt as string
    const iv = enc.encryption!.iv
    const errors = [
      await caught(decryptEnvelope(enc, `${MARK} verkeerd`, APP)),
      await caught(decryptEnvelope({ ...enc, encryption: { ...enc.encryption!, iv: 'AAAA' } }, ZIN, APP)),
      await caught(encryptEnvelope(plainEnvelope(), MARK.slice(0, 5), FAST)),
    ]
    const calls = spies.flatMap((s) => s.mock.calls.flat().map(String))
    for (const e of errors) {
      const err = e as Error
      for (const s of [String(err), err.message, err.stack ?? '', JSON.stringify(err), ...calls]) {
        expect(s).not.toContain(MARK)
        expect(s).not.toContain(ZIN)
        expect(s).not.toContain(salt)
        expect(s).not.toContain(iv)
      }
    }
  })
})

describe('§8.1 test 19 en 20: vaste fixtures', () => {
  it('geldig/versleuteld-pbkdf2.binnenzak ontsleutelt met de bekende zin naar een geldige v2-envelop', async () => {
    const value = parseJsonText(fixture('geldig/versleuteld-pbkdf2.binnenzak').text)
    expect(ajvValidate.envelope(value)).toBe(true)
    const env = await decryptEnvelope(value, FIXTURE_ZIN, APP)
    expect(env.schemaVersion).toBe(2)
    expect(env.encryption).toBeNull()
    expect(ajvValidate.envelope(env)).toBe(true)
    expect(ajvValidate.gezinsplanV2(env.payload)).toBe(true)
    // ADR-0012: history en comments komen uit de ciphertext.
    expect(env.history).toHaveLength(1)
    expect(env.comments).toHaveLength(1)
    expect(await codeOf(decryptEnvelope(value, 'een andere zin dan de juiste', APP))).toBe('verkeerde-zin')
  })

  it('de oude fixture van #10 (alg AES-GCM, kdf null, keyRef toestel) geeft onbekende-versleuteling, zonder deriveKey', async () => {
    const value = parseJsonText(fixture('geldig/versleuteld.binnenzak').text)
    const spy = vi.spyOn(crypto.subtle, 'deriveKey')
    expect(await codeOf(decryptEnvelope(value, ZIN, APP))).toBe('onbekende-versleuteling')
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('onbekende envelopvelden (review #12, ADR-0012 punt 3)', () => {
  it('gaan mee in de ciphertext en komen terug na het ontsleutelen', async () => {
    const env = { ...plainEnvelope(), owner: `${MARK}-eigenaar` } as Envelope
    const enc = await encryptEnvelope(env, ZIN, FAST)
    const text = writeEnvelope(enc)
    expectNoMarker(text)
    expect(text).not.toContain('onbekendVeld')
    const back = await decryptEnvelope(parseJsonText(text), ZIN, APP)
    expect((back as Record<string, unknown>).owner).toBe(`${MARK}-eigenaar`)
    expect((back as Record<string, unknown>).onbekendVeld).toEqual({ blijft: true })
  })
})

describe('gemanipuleerde buitenste envelop (review #12): niet-geauthenticeerde velden vallen weg', () => {
  it('velden die iemand naast de ciphertext toevoegt, komen niet in het geopende plan; de velden uit de ciphertext wel', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    // Zo ziet een bestand eruit dat na het versleutelen met een teksteditor is aangepast.
    const text = writeEnvelope(enc).replace(
      /^\{/,
      '{"ingevoegd":"MARKER-ingevoegd","onbekendVeld":"vervalst","__proto__":{"vervuild":true},',
    )
    const value = parseJsonText(text)
    const back = (await decryptEnvelope(value, ZIN, APP)) as Record<string, unknown>
    expect(back).not.toHaveProperty('ingevoegd')
    expect(JSON.stringify(back)).not.toContain('MARKER-ingevoegd')
    // Het onbekende veld uit de ciphertext wint altijd, ook als iemand ernaast een ander zet.
    expect(back.onbekendVeld).toEqual({ blijft: true })
    expect(Object.prototype.hasOwnProperty.call(back, '__proto__')).toBe(false)
    expect(({} as Record<string, unknown>).vervuild).toBeUndefined()
    // De bekende velden blijven, en het resultaat is een geldige envelop.
    expect(back.id).toBe(enc.id)
    expect(isValidEnvelope(back)).toBe(true)
  })

  it('een gewijzigd bekend veld (AAD) blijft een verkeerde-zin, ook met extra velden erbij', async () => {
    const enc = await encryptEnvelope(plainEnvelope(), ZIN, FAST)
    const tampered = { ...enc, ingevoegd: 1, updatedAt: '2026-12-15T10:30:00.000Z' }
    expect(await codeOf(decryptEnvelope(tampered, ZIN, APP))).toBe('verkeerde-zin')
  })
})

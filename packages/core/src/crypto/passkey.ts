/*
 * Laag 2: ontgrendelen met een passkey via WebAuthn-PRF (spec docs/specs/versleuteling.md §3.3
 * en §3.4, ADR-0004, B-04).
 *
 * Sleutelhiërarchie: PRF-uitvoer ─HKDF-SHA256→ KEK (AES-KW) ─omhult→ DEK. Alleen de omhulde DEK
 * staat in de sleutelopslag; de PRF-uitvoer en de KEK worden nooit bewaard.
 *
 * Geen eigen cryptografie en geen verificatie van de assertie: er is geen server, en dat hoeft
 * ook niet. Het geheim is de PRF-uitvoer. Een verkeerde of vervalste uitvoer laat `unwrapKey`
 * falen, want AES-KW controleert de integriteit (RFC 3394).
 *
 * Privacy (ADR-0001): geen netwerk (WebAuthn praat met de authenticator), geen naam of e-mail
 * van de gebruiker in de passkey, en nooit PRF-uitvoer, salts of credentialId in een fout of log.
 */
import { fromBase64Url, toBase64Url } from './base64'
import { CryptoError, randomBytes, requireSubtle } from './errors'
import { newDekId, type KeySource, type LoadedKey, type PasskeyKeyRecord } from './keystore'
import { generateDataKey } from './recordCrypto'

/** Wat we van de browser gebruiken. Injecteerbaar voor tests. */
export interface WebAuthnEnv {
  credentials: Pick<CredentialsContainer, 'create' | 'get'>
  /** `PublicKeyCredential.getClientCapabilities`, als de browser die kent. */
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>
  /** `PublicKeyCredential.signalUnknownCredential`, als de browser die kent. */
  signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>
  /** De host van de origin (standaard rp.id). */
  rpId: string
}

/** De WebAuthn van deze browser, of null zonder WebAuthn. */
export function browserWebAuthn(): WebAuthnEnv | null {
  const pkc = (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential as
    | { getClientCapabilities?: WebAuthnEnv['getClientCapabilities']; signalUnknownCredential?: WebAuthnEnv['signalUnknownCredential'] }
    | undefined
  const nav = globalThis.navigator as Navigator | undefined
  if (!pkc || !nav?.credentials) return null
  return {
    credentials: nav.credentials,
    getClientCapabilities: pkc.getClientCapabilities?.bind(pkc),
    signalUnknownCredential: pkc.signalUnknownCredential?.bind(pkc),
    rpId: globalThis.location?.hostname ?? '',
  }
}

const SALT_BYTES = 32
const utf8 = (s: string) => new TextEncoder().encode(s)
/** Een eigen kopie: de buffer van de browser kan gedeeld zijn of later wijzigen. */
function copy(b: ArrayBuffer | ArrayBufferView): Uint8Array<ArrayBuffer> {
  const src = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
  const out = new Uint8Array(src.byteLength)
  out.set(src)
  return out
}

interface PrfOutputs {
  enabled?: boolean
  results?: { first?: ArrayBuffer | ArrayBufferView }
}
const prfOf = (cred: PublicKeyCredential): PrfOutputs | undefined =>
  (cred.getClientExtensionResults() as { prf?: PrfOutputs }).prf

/**
 * Een fout van WebAuthn naar een vaste code, zonder de boodschap van de browser.
 * NotAllowedError is ook een time-out: voor de gebruiker is dat "afgebroken".
 */
function mapWebAuthnError(e: unknown): CryptoError {
  if (e instanceof CryptoError) return e
  const name = (e as { name?: unknown } | null)?.name
  if (name === 'NotSupportedError' || name === 'SecurityError') return new CryptoError('prf-niet-beschikbaar')
  return new CryptoError('passkey-geannuleerd')
}

/**
 * Vooraf controleren (§3.4): `false` als de browser zegt dat PRF niet kan, `null` als hij het
 * niet zegt (dan proberen we, en zien we het bij het registreren).
 */
export async function prfSupport(env: WebAuthnEnv | null): Promise<boolean | null> {
  if (!env) return false
  if (!env.getClientCapabilities) return null
  try {
    const caps = await env.getClientCapabilities()
    const v = caps['extension:prf']
    return typeof v === 'boolean' ? v : null
  } catch {
    return null
  }
}

export interface Registration {
  credentialId: string
  prfSalt: Uint8Array<ArrayBuffer>
  /** Null als `create` geen PRF-uitvoer gaf: dan volgt evaluatePrf (een tweede bevestiging). */
  prf: Uint8Array<ArrayBuffer> | null
}

/** Een passkey die niets doet (PRF viel weg na `create`), melden of laten opruimen (§3.4). */
async function forgetOrphan(env: WebAuthnEnv, credentialId: string) {
  try {
    await env.signalUnknownCredential?.({ rpId: env.rpId, credentialId })
  } catch {
    // Best effort: de melding in de UI legt uit hoe de gebruiker ze zelf verwijdert.
  }
}

/**
 * §3.4 Registreren. `userName` is een vaste tekst zoals "Gezinsplan op dit toestel", nooit een
 * naam of e-mailadres van de gebruiker. Gooit `prf-niet-beschikbaar` als dit toestel geen PRF
 * heeft, of `passkey-geannuleerd`.
 */
export async function registerPasskey(env: WebAuthnEnv, userName: string): Promise<Registration> {
  const prfSalt = randomBytes(SALT_BYTES)
  let cred: PublicKeyCredential
  try {
    const c = await env.credentials.create({
      publicKey: {
        rp: { name: 'binnenzak' },
        user: { id: randomBytes(16), name: userName, displayName: userName },
        challenge: randomBytes(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
        attestation: 'none',
        extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs,
      },
    })
    if (!c) throw new CryptoError('passkey-geannuleerd')
    cred = c as PublicKeyCredential
  } catch (e) {
    throw mapWebAuthnError(e)
  }
  const credentialId = toBase64Url(new Uint8Array(cred.rawId))
  const prf = prfOf(cred)
  const first = prf?.results?.first
  // Sommige platformen geven bij create alleen `enabled`, andere meteen ook de uitvoer.
  if (prf?.enabled !== true && !first) {
    await forgetOrphan(env, credentialId)
    throw new CryptoError('prf-niet-beschikbaar')
  }
  return { credentialId, prfSalt, prf: first ? copy(first) : null }
}

/**
 * §3.4 Ontgrendelen: de PRF-uitvoer van deze passkey. `userVerification: 'required'`: zonder
 * biometrie of pincode geen uitvoer. Gooit `passkey-geannuleerd` of `passkey-past-niet`.
 */
export async function evaluatePrf(env: WebAuthnEnv, credentialId: string, prfSalt: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const id = fromBase64Url(credentialId)
  if (!id) throw new CryptoError('passkey-past-niet')
  let cred: PublicKeyCredential
  try {
    const c = await env.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id }],
        userVerification: 'required',
        extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs,
      },
    })
    if (!c) throw new CryptoError('passkey-geannuleerd')
    cred = c as PublicKeyCredential
  } catch (e) {
    throw mapWebAuthnError(e)
  }
  const first = prfOf(cred)?.results?.first
  if (!first) throw new CryptoError('passkey-past-niet')
  return copy(first)
}

/**
 * PRF-uitvoer → KEK (HKDF-SHA256, §2). De uitvoer gaat meteen naar importKey en wordt daarna
 * overschreven (best effort: JavaScript kan geheugen niet betrouwbaar wissen, §1.2 punt 6).
 */
export async function deriveKek(prf: Uint8Array<ArrayBuffer>, hkdfSalt: Uint8Array<ArrayBuffer>, app: string): Promise<CryptoKey> {
  const subtle = requireSubtle()
  try {
    const base = await subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey'])
    return await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: hkdfSalt, info: utf8(`binnenzak/v1/passkey-kek/${app}`) },
      base,
      { name: 'AES-KW', length: 256 },
      false,
      ['wrapKey', 'unwrapKey'],
    )
  } finally {
    prf.fill(0)
  }
}

/**
 * Een nieuwe DEK, omhuld met de KEK (§3.1). De exporteerbare versie bestaat alleen binnen deze
 * functie: WebCrypto kan een niet-exporteerbare sleutel niet omhullen. Terug komt de versie die
 * `unwrapKey` niet-exporteerbaar teruggeeft; dat bewijst meteen dat ontgrendelen zal werken.
 */
export async function wrapNewDek(kek: CryptoKey): Promise<{ wrapped: ArrayBuffer; key: CryptoKey }> {
  const extractable = await generateDataKey(true)
  const wrapped = await requireSubtle().wrapKey('raw', extractable, kek, 'AES-KW')
  return { wrapped, key: await unwrapDek(kek, wrapped) }
}

/** De omhulde DEK terug, niet-exporteerbaar. Faalt de integriteitscontrole: `passkey-past-niet`. */
export async function unwrapDek(kek: CryptoKey, wrapped: ArrayBuffer): Promise<CryptoKey> {
  try {
    return await requireSubtle().unwrapKey('raw', wrapped, kek, 'AES-KW', { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  } catch {
    throw new CryptoError('passkey-past-niet')
  }
}

/** Wat de opslag moet kunnen bij een sleutelwissel (encrypted.ts). */
export interface RekeyableStore {
  rekey(to: LoadedKey): Promise<void>
  recordsDekId(): Promise<string | undefined>
}

export interface EnableOptions {
  source: KeySource
  store: RekeyableStore
  app: string
  registration: Registration & { prf: Uint8Array<ArrayBuffer> }
}

/**
 * §3.3 Passkey aanzetten, stappen 3 tot en met 6 (stap 1 is de melding in de UI, stap 2 het
 * registreren). Na een onderbreking:
 * - tot en met stap 4: de records staan nog op de oude DEK. `dek-nieuw` is een restant dat de
 *   volgende poging opruimt; de sleutelbron negeert het.
 * - tussen 5 en 6: de records dragen het dekId van `dek-nieuw`. De volgende start is
 *   `vergrendeld`; ontgrendelen met de passkey voert stap 6 alsnog uit (unlockWithPasskey).
 */
export async function enablePasskey({ source, store, app, registration }: EnableOptions): Promise<void> {
  const keys = source.keys
  const current = source.current()
  if (!current) throw new CryptoError('vergrendeld')
  const dek = await keys.get('dek')
  if (!dek || dek.mode !== 'toestel' || dek.dekId !== current.dekId) throw new CryptoError('herversleutelen-mislukt')

  // Een restant van een onderbroken poging (stap ≤ 4): de records staan er niet op, anders was
  // de sleutelbron `vergrendeld` geweest.
  const stale = await keys.get('dek-nieuw')
  if (stale && stale.dekId !== (await store.recordsDekId())) await keys.delete('dek-nieuw')

  // Stap 3.
  const hkdfSalt = randomBytes(SALT_BYTES)
  const kek = await deriveKek(registration.prf, hkdfSalt, app)
  const { wrapped, key } = await wrapNewDek(kek)
  const dekId = newDekId()
  const record: PasskeyKeyRecord = {
    id: 'dek-nieuw',
    v: 1,
    dekId,
    mode: 'passkey',
    createdAt: new Date().toISOString(),
    wrapped,
    credentialId: registration.credentialId,
    prfSalt: registration.prfSalt.buffer.slice(0),
    hkdfSalt: hkdfSalt.buffer.slice(0),
  }
  // Stap 4. `add`: twee tabbladen die tegelijk aanzetten, kunnen elkaar niet overschrijven.
  if (!(await keys.add(record))) throw new CryptoError('herversleutelen-mislukt')

  // Stap 5: alles opnieuw versleutelen, in één transactie.
  try {
    await store.rekey({ key, dekId })
  } catch (e) {
    // Gebeurde de transactie toch (de fout kwam erna), dan verder naar stap 6.
    if ((await store.recordsDekId().catch(() => undefined)) !== dekId) {
      await keys.delete('dek-nieuw').catch(() => {})
      throw e
    }
  }
  source.setUnlocked({ key, dekId })

  // Stap 6. Verdween `dek-nieuw` intussen (een ander tabblad ruimde het op, wat alleen kan bij
  // twee gelijktijdige pogingen), dan zetten we het terug: de records staan er nu op.
  try {
    await keys.promote(dekId)
  } catch {
    await keys.add(record)
    await keys.promote(dekId)
  }
}

export interface UnlockOptions {
  source: KeySource
  env: WebAuthnEnv
  app: string
  /** De meta `dekId` van de records. */
  recordsDekId: string | undefined
}

/** Het record dat de passkey moet openen: `dek-nieuw` na een onderbreking tussen stap 5 en 6. */
async function lockedRecord(source: KeySource, recordsDekId: string | undefined): Promise<PasskeyKeyRecord> {
  const pending = await source.keys.get('dek-nieuw')
  if (pending?.mode === 'passkey' && pending.dekId === recordsDekId) return pending
  const dek = await source.keys.get('dek')
  if (dek?.mode !== 'passkey') throw new CryptoError('passkey-past-niet')
  return dek
}

/** De passkey van dit toestel (voor de UI), of null. */
export async function passkeyCredentialId(source: KeySource, recordsDekId: string | undefined): Promise<string | null> {
  try {
    return (await lockedRecord(source, recordsDekId)).credentialId
  } catch {
    return null
  }
}

/**
 * §3.3 Ontgrendelen (`vergrendeld` → `open`): PRF, HKDF, `unwrapKey`. Ook het herstel na een
 * onderbreking tussen stap 5 en 6 van het aanzetten.
 */
export async function unlockWithPasskey({ source, env, app, recordsDekId }: UnlockOptions): Promise<void> {
  const record = await lockedRecord(source, recordsDekId)
  const prf = await evaluatePrf(env, record.credentialId, new Uint8Array(record.prfSalt.slice(0)))
  const kek = await deriveKek(prf, new Uint8Array(record.hkdfSalt.slice(0)), app)
  const key = await unwrapDek(kek, record.wrapped)
  if (record.id === 'dek-nieuw') await source.keys.promote(record.dekId)
  source.setUnlocked({ key, dekId: record.dekId })
}

/**
 * §3.3 Passkey uitzetten (`open` → `open`, mode `toestel`): de ontgrendelde, niet-exporteerbare
 * DEK als CryptoKey bewaren in plaats van het passkey-record. Geen herversleuteling nodig. De
 * passkey zelf blijft in de sleutelhanger van het toestel (de UI zegt hoe ze weg kan).
 */
export async function disablePasskey(source: KeySource): Promise<void> {
  const current = source.current()
  const dek = await source.keys.get('dek')
  if (!dek || dek.mode !== 'passkey') return
  if (!current || current.dekId !== dek.dekId) throw new CryptoError('vergrendeld')
  await source.keys.replaceDek({ id: 'dek', v: 1, dekId: current.dekId, mode: 'toestel', key: current.key, createdAt: new Date().toISOString() })
}

/**
 * De passkeys waar de sleutels van dit toestel naar verwijzen (`dek` en `dek-nieuw` in modus
 * `passkey`), zonder dubbels. Voor het wissen (§11 punt 13): wissen neemt ook de DEK mee, en
 * daarmee valt de passkey weg. Waarom de UI dat vooraf moet weten: de gebruiker koos laag 2
 * bewust (ADR-0004, B-04); die laag mag niet stil verdwijnen. Een record dat niet te lezen is,
 * geeft een fout: de oproeper gaat dan uit van "misschien een passkey" en waarschuwt toch.
 */
export async function passkeyCredentialIds(source: KeySource): Promise<string[]> {
  const ids: string[] = []
  for (const id of ['dek', 'dek-nieuw'] as const) {
    const r = await source.keys.get(id)
    if (r?.mode === 'passkey' && !ids.includes(r.credentialId)) ids.push(r.credentialId)
  }
  return ids
}

/**
 * Na het wissen: de passkeys die nergens meer toe dienen aan de browser melden, zodat die ze uit
 * de sleutelhanger kan halen (§11 punt 13). Waarom dat mag: zonder de omhulde DEK opent zo'n
 * passkey niets meer, ook niet op een ander toestel (elk toestel registreert zijn eigen). Best
 * effort: blijft een passkey staan, dan zegt de melding hoe de gebruiker ze zelf verwijdert.
 * Alleen een lokale oproep aan de browser, geen netwerkverkeer (ADR-0001).
 */
export async function forgetPasskeyCredentials(env: WebAuthnEnv | null, credentialIds: readonly string[]): Promise<void> {
  if (!env) return
  for (const id of credentialIds) await forgetOrphan(env, id)
}

/** De stand van de passkey op dit toestel (voor de instellingen). */
export async function passkeyEnabled(source: KeySource): Promise<boolean> {
  return (await source.keys.get('dek'))?.mode === 'passkey'
}

/*
 * ALLEEN VOOR TESTS. Een nep-authenticator met PRF (spec versleuteling.md §8.1 test 9): geeft
 * voor dezelfde passkey en dezelfde salt altijd dezelfde uitvoer, zoals een echte. Een andere
 * `secret` is een andere passkey.
 */
import type { WebAuthnEnv } from './passkey'

export interface FakeAuthenticatorOptions {
  /** PRF-uitvoer al bij `create` (sommige platformen), anders pas bij `get`. */
  prfOnCreate?: boolean
  /** `prf.enabled` bij `create`. false: dit toestel heeft geen PRF. */
  prfEnabled?: boolean
  /** Het geheim van de authenticator. */
  secret?: Uint8Array<ArrayBuffer>
  capabilities?: Record<string, boolean>
}

export function fakeAuthenticator(o: FakeAuthenticatorOptions = {}) {
  const secret = o.secret ?? crypto.getRandomValues(new Uint8Array(32))
  const calls = { create: 0, get: 0, signal: 0 }
  const prfFor = async (salt: BufferSource) => {
    const s = new Uint8Array(salt instanceof ArrayBuffer ? salt : (salt as ArrayBufferView).buffer)
    return crypto.subtle.digest('SHA-256', new Uint8Array([...secret, ...s]))
  }
  const firstOf = (opts?: CredentialCreationOptions | CredentialRequestOptions) =>
    (opts?.publicKey?.extensions as { prf?: { eval?: { first?: BufferSource } } } | undefined)?.prf?.eval?.first
  const env: WebAuthnEnv = {
    rpId: 'localhost',
    credentials: {
      async create(opts) {
        calls.create++
        const salt = firstOf(opts)
        const first = o.prfOnCreate && salt ? await prfFor(salt) : undefined
        const rawId = crypto.getRandomValues(new Uint8Array(16)).buffer
        return {
          rawId,
          getClientExtensionResults: () => ({ prf: { enabled: o.prfEnabled ?? true, ...(first ? { results: { first } } : {}) } }),
        } as unknown as Credential
      },
      async get(opts) {
        calls.get++
        const salt = firstOf(opts)
        const first = salt && (o.prfEnabled ?? true) ? await prfFor(salt) : undefined
        return {
          rawId: new ArrayBuffer(16),
          getClientExtensionResults: () => ({ prf: first ? { results: { first } } : {} }),
        } as unknown as Credential
      },
    },
    getClientCapabilities: o.capabilities ? async () => o.capabilities! : undefined,
    async signalUnknownCredential() {
      calls.signal++
    },
  }
  return { env, calls, secret }
}

/** Een authenticator die annuleert (NotAllowedError), zoals de gebruiker of een time-out. */
export function cancellingAuthenticator(): WebAuthnEnv {
  const err = () => Promise.reject(new DOMException('geannuleerd', 'NotAllowedError'))
  return { rpId: 'localhost', credentials: { create: err, get: err } }
}

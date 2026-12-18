import { describe, expect, it, vi } from 'vitest'
import { LICENSE_API_BASE, LICENSE_TOKEN_PATH, MAX_RESPONSE_BYTES, fetchLicenseToken } from './fetch'
import { LicenseError, type LicenseErrorCode } from './types'

// Spec licentietoken §6 en §10.4 (C4, C5): alleen het SSO-token gaat naar de API, nooit inhoud.

const TOKEN = 'aGVhZGVy.cGF5bG9hZA.c2ln'

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })

function fakeFetch(response: Response | (() => Promise<Response>)) {
  return vi.fn<typeof fetch>(async () => (typeof response === 'function' ? response() : response.clone()))
}

const run = (f: typeof fetch, extra: Partial<Parameters<typeof fetchLicenseToken>[0]> = {}) =>
  fetchLicenseToken({ fetch: f, getSsoToken: async () => 'sso-token', ...extra })

async function expectCode(p: Promise<unknown>, code: LicenseErrorCode) {
  const error = await p.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(LicenseError)
  expect((error as LicenseError).code).toBe(code)
}

describe('fetchLicenseToken', () => {
  it('C4: POST zonder body, met Authorization, credentials omit, naar https://api.binnenzak.be', async () => {
    const f = fakeFetch(json({ token: TOKEN }))
    await expect(run(f)).resolves.toBe(TOKEN)
    expect(f).toHaveBeenCalledTimes(1)
    const [url, init] = f.mock.calls[0]
    expect(LICENSE_API_BASE).toBe('https://api.binnenzak.be')
    expect(url).toBe(`https://api.binnenzak.be${LICENSE_TOKEN_PATH}`)
    expect(init?.method).toBe('POST')
    expect(init?.body).toBeUndefined()
    expect(init?.credentials).toBe('omit')
    expect(init?.cache).toBe('no-store')
    expect(init?.redirect).toBe('error')
    expect(init?.referrerPolicy).toBe('no-referrer')
    const headers = new Headers(init?.headers)
    expect(headers.get('Authorization')).toBe('Bearer sso-token')
    // Alleen deze header: geen inhoud, namen, e-mailadressen of plan-ID's (ADR-0001).
    expect([...headers.keys()]).toEqual(['authorization'])
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('weigert een baseUrl die geen https-origin is', async () => {
    for (const baseUrl of ['http://api.binnenzak.be', 'https://api.binnenzak.be/pad', 'javascript:alert(1)', 'nonsens']) {
      const f = fakeFetch(json({ token: TOKEN }))
      await expect(run(f, { baseUrl })).rejects.toThrow()
      expect(f).not.toHaveBeenCalled()
    }
  })

  it.each([
    ['een extra veld', () => json({ token: TOKEN, user: 'x' })],
    ['geen token', () => json({})],
    ['token geen string', () => json({ token: 5 })],
    ['een array', () => json([TOKEN])],
    ['geen JSON', () => json('{"token":')],
    ['verkeerd content-type', () => json({ token: TOKEN }, { headers: { 'Content-Type': 'text/html' } })],
    ['geen content-type', () => new Response(JSON.stringify({ token: TOKEN }), { status: 200 })],
    ['groter dan 8 KB', () => json({ token: 'a'.repeat(MAX_RESPONSE_BYTES) })],
    ['een 500', () => json({ token: TOKEN }, { status: 500 })],
    ['een 204', () => new Response(null, { status: 204 })],
    ['een 404', () => json({}, { status: 404 })],
  ])('C5: %s geeft server-fout', async (_, response) => {
    await expectCode(run(fakeFetch(response())), 'server-fout')
  })

  it('C5: 401 en 403 geven server-weigert', async () => {
    await expectCode(run(fakeFetch(json({ error: 'x' }, { status: 401 }))), 'server-weigert')
    await expectCode(run(fakeFetch(json({ error: 'x' }, { status: 403 }))), 'server-weigert')
  })

  it('C5: een groot antwoord zonder Content-Length wordt na 8 KB afgebroken', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(4096))
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(chunk)
        if (pulled > 100) controller.close()
      },
    })
    await expectCode(run(fakeFetch(() => Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } })))), 'server-fout')
    expect(pulled).toBeLessThan(10)
  })

  it('C6: een netwerkfout geeft netwerk', async () => {
    const f = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expectCode(run(f), 'netwerk')
  })

  it('C6: time-out na 10 s geeft netwerk', async () => {
    vi.useFakeTimers()
    try {
      const f = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      }))
      const p = run(f)
      const check = expectCode(p, 'netwerk')
      await vi.advanceTimersByTimeAsync(10_000)
      await check
    } finally {
      vi.useRealTimers()
    }
  })

  it('volgt een signaal van de oproeper', async () => {
    const controller = new AbortController()
    const f = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    }))
    // Afbreken tijdens het request.
    const p = run(f, { signal: controller.signal })
    await vi.waitFor(() => expect(f).toHaveBeenCalled())
    controller.abort()
    await expectCode(p, 'netwerk')
    // Al afgebroken: geen request.
    const g = vi.fn<typeof fetch>()
    await expectCode(run(g, { signal: controller.signal }), 'netwerk')
    expect(g).not.toHaveBeenCalled()
  })

  it('zonder SSO-token geen request', async () => {
    const f = fakeFetch(json({ token: TOKEN }))
    await expectCode(run(f, { getSsoToken: async () => { throw new Error('niet aangemeld') } }), 'netwerk')
    await expectCode(run(f, { getSsoToken: async () => '' }), 'netwerk')
    await expectCode(run(f, { getSsoToken: async () => 'a\r\nX-Inject: 1' }), 'netwerk')
    expect(f).not.toHaveBeenCalled()
  })

  it('zonder `fetch`: de fetch van de browser, pas bij het verzoek opgezocht, met dezelfde opties (#187)', async () => {
    const f = fakeFetch(json({ token: TOKEN }))
    vi.stubGlobal('fetch', f)
    try {
      await expect(fetchLicenseToken({ getSsoToken: async () => 'sso-token' })).resolves.toBe(TOKEN)
      expect(f).toHaveBeenCalledTimes(1)
      const [url, init] = f.mock.calls[0]
      expect(url).toBe(`${LICENSE_API_BASE}${LICENSE_TOKEN_PATH}`)
      expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
      expect(init?.body).toBeUndefined()
      expect(init?.headers).toEqual({ Authorization: 'Bearer sso-token' })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

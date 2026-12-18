import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { parseJwks, type LicenseSession, type TrustedJwks } from '@binnenzak/license'
import { LicenseContext, createAppLicenseSession, useOrganisationLicense } from './license'
import { t } from './i18n'
import App from './App'
import { serializePlan } from './format/signaleringsplan'
import { chromeWindow, safariWindow } from './test/fakeFiles'
import { ALLE_MARKERINGEN, M, metMarkeringen, testSession } from './test/markeerplan'
import { generateTestKey, jwksOf, signTestToken, validClaims, type TestKey } from '../../../packages/license/src/testkit'

/*
 * #187, acceptatiecriterium 3 (ADR-0001, spec licentietoken §6 en §9): het Signaleringsplan
 * stuurt naar de licentie-API alleen het token-verzoek, zoals Gezinsplan, nooit inhoud. Alle
 * netwerk-API's worden onderschept tijdens de start, een vernieuwing en een bewerking van een
 * plan met fictieve inhoud.
 *
 * Waarom de JWKS hier vervangen wordt: de meegebouwde packages/license/jwks.json is nog leeg (de
 * tekensleutel komt met de livegang van #18). Zonder geldige token blijft de app in `readonly`
 * en is er geen bewerking om te onderscheppen. Alleen de vertrouwde sleutels worden vervangen;
 * het verzoek, de cache en de sessie zijn de echte.
 */
const sleutel = vi.hoisted(() => ({ jwks: null as TrustedJwks | null }))
vi.mock('@binnenzak/license', async (orig) => {
  const echt = await orig<typeof import('@binnenzak/license')>()
  return {
    ...echt,
    createLicenseSession: (o: Parameters<typeof echt.createLicenseSession>[0]) =>
      echt.createLicenseSession({ ...o, jwks: sleutel.jwks ?? o.jwks }),
  }
})

const SSO = 'sso-test-token'
const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
let key: TestKey
let root: Root | undefined
let host: HTMLElement

interface Verzoek {
  url: string
  init: RequestInit | undefined
}
let verzoeken: Verzoek[]
let anderNetwerk: ReturnType<typeof vi.fn>

beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  key = await generateTestKey('test-187-privacy')
  sleutel.jwks = parseJwks(jwksOf(key))
})

beforeEach(() => {
  verzoeken = []
  const now = Math.floor(Date.now() / 1000)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      verzoeken.push({ url: String(input), init })
      const token = await signTestToken(validClaims({ apps: ['gezinsplan', 'signaleringsplan'], iat: now, exp: now + 7 * 86400, graceUntil: now + 21 * 86400 }), key)
      return new Response(JSON.stringify({ token }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  anderNetwerk = vi.fn()
  vi.stubGlobal('XMLHttpRequest', anderNetwerk)
  vi.stubGlobal('WebSocket', anderNetwerk)
  vi.stubGlobal('EventSource', anderNetwerk)
  Object.defineProperty(navigator, 'sendBeacon', { value: anderNetwerk, configurable: true })
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

/** Zoals de app het zal doen zodra aanmelden (#21) bestaat: de licentie van de organisatie in de context. */
function Organisatie({ session, children }: { session: LicenseSession; children: ReactNode }) {
  const license = useOrganisationLicense({ getSsoToken: async () => SSO, shared: false, session })
  return <LicenseContext.Provider value={license}>{children}</LicenseContext.Provider>
}

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const click = async (text: string) => {
  const b = button(text)
  expect(b, text).toBeTruthy()
  await act(async () => b!.click())
}

function planBestand(): string {
  const ts = testSession(createFileConnector({ window: safariWindow().window }))
  ts.session.newPlan()
  ts.session.update(metMarkeringen(ts.session.snapshot().doc!.plan))
  const doc = ts.session.snapshot().doc!
  return serializePlan(doc.plan, doc.meta)
}

/** Alles wat een verzoek naar buiten kan dragen: URL, methode, headers en body. */
const zichtbaar = (v: Verzoek) => JSON.stringify({ url: v.url, method: v.init?.method, headers: v.init?.headers, body: v.init?.body ?? null })

describe('licentie-API: alleen het token-verzoek, nooit inhoud (#187)', () => {
  it('start, vernieuwing en bewerking: alleen POST /v1/token zonder body, met alleen Authorization', async () => {
    const files = chromeWindow()
    const session = createAppLicenseSession({ getSsoToken: async () => SSO, shared: false })
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <Organisatie session={session}>
          <App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: files.window }) }} />
        </Organisatie>,
      ),
    )
    // Start: de gecachete token (geen), daarna één vernieuwing.
    await vi.waitFor(() => expect(verzoeken).toHaveLength(1))
    await vi.waitFor(() => expect(session.snapshot().status.state).toBe('active'))

    // Een plan met fictieve inhoud openen en bewerken.
    files.choose(planBestand())
    await click(t('app.openen'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(M.voornaam))
    await act(async () => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')!.click())
    const voornaam = [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(t('editor.voornaam')))!.control as HTMLInputElement
    expect(voornaam.disabled).toBe(false)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(voornaam, `${M.voornaam}-bewerkt`)
      voornaam.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(`${M.voornaam}-bewerkt`))
    await click(t('app.bewarenAlsBestand'))
    await vi.waitFor(() => expect(files.text()).toContain(`${M.voornaam}-bewerkt`))
    // Een bewerking, openen of bewaren stuurt niets.
    expect(verzoeken).toHaveLength(1)

    // Een vernieuwing (elke 12 uur, of na `online`): hetzelfde verzoek.
    await act(async () => void (await session.refresh()))
    expect(verzoeken).toHaveLength(2)

    for (const v of verzoeken) {
      expect(v.url).toBe('https://api.binnenzak.be/v1/token')
      expect(v.init?.method).toBe('POST')
      expect(v.init?.body).toBeUndefined()
      expect(v.init?.headers).toEqual({ Authorization: `Bearer ${SSO}` })
      expect(v.init?.credentials).toBe('omit')
      expect(v.init?.redirect).toBe('error')
      expect(v.init?.referrerPolicy).toBe('no-referrer')
      const tekst = zichtbaar(v)
      for (const m of ALLE_MARKERINGEN) expect(tekst).not.toContain(m)
      // Ook geen naam van de app: de API kan niet zien welke app vraagt (B-60, B-11).
      expect(tekst).not.toContain('signaleringsplan')
    }
    expect(anderNetwerk).not.toHaveBeenCalled()
  })

  it('het verzoek is identiek aan dat van Gezinsplan (methode, URL, headers, body en opties)', async () => {
    const { createAppLicenseSession: gezinsplanSessie } = await import('../../gezinsplan/src/license')
    await createAppLicenseSession({ getSsoToken: async () => SSO, shared: false }).refresh()
    await gezinsplanSessie({ getSsoToken: async () => SSO, shared: false }).refresh()
    expect(verzoeken).toHaveLength(2)
    const [sp, gp] = verzoeken.map((v) => ({ url: v.url, init: { ...v.init, signal: undefined } }))
    expect(sp).toEqual(gp)
  })

  it('zonder aanmelding (gratis, B-10) geen enkel verzoek', async () => {
    const files = chromeWindow()
    root = createRoot(host)
    await act(async () => root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: files.window }) }} />))
    await vi.waitFor(() => expect(button(t('app.openen'))).toBeTruthy())
    files.choose(planBestand())
    await click(t('app.openen'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    expect(verzoeken).toHaveLength(0)
    expect(anderNetwerk).not.toHaveBeenCalled()
  })
})

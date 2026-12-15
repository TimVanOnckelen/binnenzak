/*
 * Alles van deze origin wissen (#13, ADR-0007): IndexedDB, localStorage, sessionStorage,
 * Cache Storage en de registratie van de service worker (#108, ADR-0017, shell.md §2.5 en §7.4). Voor de modus `shared`: bij de start (restanten), bij afmelden en na inactiviteit.
 *
 * Puur in de zin van de regels van dit pakket: alle browser-API's worden geïnjecteerd, zodat dit
 * zonder DOM testbaar is. Een opslag die niet meegegeven is, wordt niet aangeraakt.
 *
 * Privacy (ADR-0001):
 * - Er wordt niets gelezen uit wat gewist wordt: geen getItem, geen cursor, alleen clear/delete.
 * - De log bevat alleen een vaste stapnaam en een foutnaam uit een allowlist. Nooit een
 *   databasenaam, een cachenaam of een foutboodschap: die kunnen inhoud citeren.
 */

export type WipeStep = 'indexeddb-lijst' | 'indexeddb' | 'localstorage' | 'sessionstorage' | 'cache-storage' | 'service-worker'

export interface WipeResult {
  /** true als elke stap lukte. */
  ok: boolean
  /** De stappen die (deels) mislukten, in volgorde, zonder dubbels. */
  failed: WipeStep[]
}

type StorageClear = Pick<Storage, 'clear'>

export interface WipeDeps {
  indexedDB?: Pick<IDBFactory, 'deleteDatabase'> & { databases?: () => Promise<{ name?: string }[]> }
  /**
   * Databases die zeker gewist moeten worden, ook als `databases()` ontbreekt (Firefox < 126)
   * of faalt. Wordt altijd samengevoegd met wat `databases()` teruggeeft.
   */
  knownDatabases: readonly string[]
  /** Een getter, omdat `window.localStorage` zelf kan gooien (geblokkeerde cookies). */
  localStorage?: () => StorageClear
  sessionStorage?: () => StorageClear
  caches?: Pick<CacheStorage, 'keys' | 'delete'>
  /**
   * `navigator.serviceWorker` (#108). Waarom opheffen: in `shared` mag er geen worker zijn
   * (shell.md §7.4); een worker die blijft, vult zijn cache na het wissen opnieuw. Bij "Alles
   * wissen" in `personal` registreert de volgende start hem opnieuw.
   */
  serviceWorker?: { getRegistrations(): Promise<readonly { unregister(): Promise<boolean> }[]> }
  /**
   * Wacht op een registratie van de worker die in deze pagina nog loopt (lopendeWorkerRegistratie).
   * Waarom: getRegistrations() ziet een registratie die nog bezig is niet altijd, en dan zou ze na
   * het wissen blijven staan (review #108). Begrensd door `timeoutMs`; een fout telt niet.
   */
  wachtOpWorker?: () => Promise<unknown>
  /** Krijgt alleen de stap en de foutnaam. Standaard console.warn. */
  log?: (step: WipeStep, errorName: string) => void
  /**
   * Hoe lang we na `blocked` nog wachten tot het andere tabblad zijn verbinding sluit.
   * Waarom niet oneindig: een open tabblad kan de verwijdering onbeperkt ophouden, en de gebruiker
   * moet dan een melding krijgen in plaats van een app die blijft hangen.
   */
  blockedTimeoutMs?: number
  /** Vangnet als een browser helemaal geen event stuurt. */
  timeoutMs?: number
}

/** Dezelfde allowlist als errorName in de app en toConnectorError: een eigen `name` kan inhoud bevatten. */
export function safeErrorName(error: unknown): string {
  const name = (error as { name?: unknown } | null)?.name
  return typeof name === 'string' && /^[A-Za-z]{1,64}$/.test(name) ? name : 'onbekende fout'
}

class StepError extends Error {
  constructor(name: string) {
    super(name)
    this.name = name
  }
}

function deleteOne(factory: Pick<IDBFactory, 'deleteDatabase'>, name: string, blockedMs: number, totalMs: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let done = false
    let blockedTimer: ReturnType<typeof setTimeout> | undefined
    const finish = (error?: Error) => {
      if (done) return
      done = true
      clearTimeout(blockedTimer)
      clearTimeout(totalTimer)
      if (error) reject(error)
      else resolve()
    }
    const totalTimer = setTimeout(() => finish(new StepError('TimeoutError')), totalMs)
    let req: IDBOpenDBRequest
    try {
      req = factory.deleteDatabase(name)
    } catch (error) {
      finish(error instanceof Error ? error : new StepError(safeErrorName(error)))
      return
    }
    req.onsuccess = () => finish()
    req.onerror = () => finish(new StepError(safeErrorName(req.error)))
    req.onblocked = () => {
      blockedTimer ??= setTimeout(() => finish(new StepError('Blocked')), blockedMs)
    }
  })
}

export async function wipeOrigin(deps: WipeDeps): Promise<WipeResult> {
  const failed: WipeStep[] = []
  const log = deps.log ?? ((step, name) => console.warn('Wissen: stap mislukt:', step, name))
  const fail = (step: WipeStep, error: unknown) => {
    if (!failed.includes(step)) failed.push(step)
    log(step, safeErrorName(error))
  }

  // Alle stappen los van elkaar: een geblokkeerde database mag het wissen van localStorage en
  // Cache Storage niet tegenhouden.
  const idb = deps.indexedDB
  const idbStep = (async () => {
    if (!idb) return
    const names = new Set(deps.knownDatabases)
    if (typeof idb.databases === 'function') {
      try {
        for (const d of await idb.databases()) if (typeof d.name === 'string') names.add(d.name)
      } catch (error) {
        fail('indexeddb-lijst', error)
      }
    }
    const results = await Promise.allSettled(
      [...names].map((n) => deleteOne(idb, n, deps.blockedTimeoutMs ?? 1_000, deps.timeoutMs ?? 5_000)),
    )
    for (const r of results) if (r.status === 'rejected') fail('indexeddb', r.reason)
  })()

  const clearStorage = (step: WipeStep, get?: () => StorageClear) => {
    if (!get) return
    try {
      get().clear()
    } catch (error) {
      fail(step, error)
    }
  }
  clearStorage('localstorage', deps.localStorage)
  clearStorage('sessionstorage', deps.sessionStorage)

  const sw = deps.serviceWorker
  const wacht = deps.wachtOpWorker
  const swStep = (async () => {
    if (!sw) return
    if (wacht) {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          Promise.resolve().then(wacht),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, deps.timeoutMs ?? 5_000)
          }),
        ])
      } catch {
        // Een mislukte registratie laat niets achter; het opheffen hieronder kijkt hoe dan ook.
      } finally {
        clearTimeout(timer)
      }
    }
    try {
      await Promise.all((await sw.getRegistrations()).map((r) => r.unregister()))
      // Waarom nog eens kijken in plaats van op `false` van unregister() te steunen: `false` kan ook
      // betekenen dat een ander tabblad hem net ophief (twee tabbladen wissen tegelijk in `shared`).
      // Wat telt, is dat er daarna geen enkele registratie meer is.
      if ((await sw.getRegistrations()).length > 0) fail('service-worker', new StepError('UnregisterFailed'))
    } catch (error) {
      fail('service-worker', error)
    }
  })()

  // Cache Storage pas na het opheffen van de worker. Waarom: een worker die nog installeert, kan
  // met cache.addAll de cache opnieuw vullen na een wisstap die te vroeg kwam (review #108,
  // ADR-0007: Cache Storage leeg in `shared`). Een mislukte stap service-worker houdt dit niet tegen.
  const caches = deps.caches
  const cacheStep = (async () => {
    await swStep
    if (!caches) return
    try {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    } catch (error) {
      fail('cache-storage', error)
    }
  })()

  await Promise.all([idbStep, cacheStep, swStep])
  return { ok: failed.length === 0, failed }
}

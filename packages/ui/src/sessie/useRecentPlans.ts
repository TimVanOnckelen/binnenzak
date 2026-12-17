/*
 * De recente documenten van een app (#104, spec startscherm §4 en §5.4, ADR-0015, B-30; #172
 * verhuisd uit Gezinsplan, recentPlans.ts).
 *
 * De lijst zelf (id, app, soort, sleutel, tijdstip) staat in @binnenzak/core en bevat nooit een
 * titel. Hier zit wat een app erbovenop doet: onthouden welk document open werd, en kiezen welke
 * verwijzing "Verder met je laatste plan" mag tonen. In de modus `shared` doet de lijst niets.
 */
import { useEffect, useMemo, useState } from 'react'
import { createRecentStore, findLastPlan, type DeviceMode, type LastPlan, type PeekResult } from '@binnenzak/core'

export interface RecentPlans {
  /** Onthoudt dat dit document bewaard staat. Doet niets in `shared`, en slikt elke fout in. */
  remember: (documentId: string) => void
  find: (peek: (key: string) => Promise<PeekResult>, keep?: string | null) => Promise<LastPlan | null>
  /**
   * Haalt de verwijzing naar dit document uit de lijst (#106). Geeft false als dat niet lukte.
   * Via list() en het id uit de lijst: de vorm van het id is van @binnenzak/core, niet van de app.
   */
  forget: (documentId: string) => Promise<boolean>
  /**
   * Wist de lijst van deze app. Gooit bij een opslagfout (een RecentError, zonder inhoud).
   * Waarom niet stil inslikken: bij "Gegevens van dit toestel wissen" mag de app dan niet melden
   * dat alles gewist is (ADR-0007). De aanroeper beslist wat de fout betekent.
   */
  clear: () => Promise<void>
}

export interface RecentPlansOptions {
  /** De app-ID (bv. `gezinsplan`). */
  app: string
  /** De modus `shared`: dan schrijft en leest de lijst niets. */
  shared: boolean
  /** Injecteerbaar voor tests. Standaard `globalThis.indexedDB`. */
  indexedDB?: IDBFactory | null
}

export function useRecentPlans({ app, shared, indexedDB }: RecentPlansOptions): RecentPlans {
  // De modus wordt per oproep gelezen: wordt het tabblad tijdens de sessie `shared`, dan stopt de
  // module meteen (spec §6). De waarde leeft in een sluiting, zodat de module hem ook tijdens het
  // renderen mag krijgen.
  const [handle] = useState(() => {
    let isShared = shared
    return {
      setShared: (value: boolean) => {
        isShared = value
      },
      mode: (): DeviceMode => (isShared ? 'shared' : 'personal'),
      recent: createRecentStore({
        app,
        mode: () => (isShared ? 'shared' : 'personal'),
        ...(indexedDB === undefined ? {} : { indexedDB }),
        // De module logt zelf alleen een bewerking en een foutnaam; hier niets extra's.
        log: () => {},
      }),
    }
  })
  const { recent } = handle
  useEffect(() => {
    handle.setShared(shared)
  }, [handle, shared])
  useEffect(() => () => recent.close(), [recent])
  return useMemo<RecentPlans>(
    () => ({
      remember: (documentId) => {
        void recent.add({ kind: 'indexeddb', key: documentId }).catch(() => {})
      },
      find: (peek, keep) => findLastPlan(recent, peek, handle.mode(), keep),
      forget: async (documentId) => {
        try {
          for (const ref of await recent.list()) if (ref.key === documentId) await recent.remove(ref.id)
          return true
        } catch {
          return false
        }
      },
      clear: () => recent.clear(),
    }),
    [recent, handle],
  )
}

/*
 * Recente plannen in Gezinsplan (#104, spec startscherm §4 en §5.4, ADR-0015).
 *
 * De lijst zelf (id, app, soort, sleutel, tijdstip) staat in @binnenzak/core en bevat nooit een
 * titel. Hier zit alleen wat de app erbovenop doet: onthouden welk plan open werd, en kiezen welke
 * verwijzing "Verder met je laatste plan" mag tonen. In de modus `shared` doet de lijst niets.
 */
import { useEffect, useMemo, useState } from 'react'
import { RECENT_MAX_PER_APP, createRecentStore, type DeviceMode, type RecentStore } from '@binnenzak/core'
import { APP_ID } from './format/gezinsplan'

/** Het laatste plan dat bruikbaar is, met zijn titel (gelezen uit het document) en tijdstip. */
export interface LastPlan {
  key: string
  at: string
  /** Leeg als het plan geen titel heeft of de titel niet te lezen was. */
  title: string
}

export type PeekResult = { title: string } | 'niet-gevonden' | 'mislukt'

/**
 * Zoekt de eerste verwijzing waarvan het document nog bestaat (spec §5.4). Een verwijzing naar
 * een document dat er niet meer is, wordt verwijderd. Geeft null in de modus `shared`, bij een
 * lege lijst, of als IndexedDB niet bruikbaar is: dan is er gewoon geen "Verder".
 */
export async function findLastPlan(
  recent: Pick<RecentStore, 'list' | 'remove'>,
  peek: (key: string) => Promise<PeekResult>,
  mode: DeviceMode,
  /**
   * Een verwijzing die de gebruiker zelf mag laten verwijderen (#106): de overdracht van de
   * launcher wees naar een plan dat er niet meer is. Die wordt hier niet stil verwijderd en ook
   * niet als "Verder" getoond; de app toont een melding met de keuze.
   */
  keep?: string | null,
): Promise<LastPlan | null> {
  if (mode !== 'personal') return null
  let refs
  try {
    refs = await recent.list()
  } catch {
    return null
  }
  for (const ref of refs.slice(0, RECENT_MAX_PER_APP)) {
    if (keep && ref.key === keep) continue
    const found = await peek(ref.key)
    if (found === 'mislukt') return null
    if (found === 'niet-gevonden') {
      await recent.remove(ref.id).catch(() => {})
      continue
    }
    return { key: ref.key, at: ref.at, title: found.title }
  }
  return null
}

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

export function useRecentPlans(shared: boolean): RecentPlans {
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
        app: APP_ID,
        mode: () => (isShared ? 'shared' : 'personal'),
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

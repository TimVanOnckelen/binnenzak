/*
 * "Verder met je laatste plan" (#104, spec startscherm §5.4, ADR-0015; #172 verhuisd uit
 * Gezinsplan, recentPlans.ts).
 *
 * De recente lijst (recent.ts) bevat nooit een titel (B-30). De titel leest de app pas hier, uit
 * het document zelf, via `peek`; ze gaat nergens heen behalve naar de zichtbare tekst van het
 * startscherm. In de modus `shared` is er geen "Verder".
 */
import type { DeviceMode } from './devicePolicy'
import { RECENT_MAX_PER_APP, type RecentStore } from './recent'

/** Het laatste document dat bruikbaar is, met zijn titel (gelezen uit het document) en tijdstip. */
export interface LastPlan {
  key: string
  at: string
  /** Leeg als het document geen titel heeft of de titel niet te lezen was. */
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
   * launcher wees naar een document dat er niet meer is. Die wordt hier niet stil verwijderd en
   * ook niet als "Verder" getoond; de app toont een melding met de keuze.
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

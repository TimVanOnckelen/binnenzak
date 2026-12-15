/*
 * Overdracht van de shell naar een app (#106, shell.md §2.3): welk document de app bij de start
 * moet openen, via `sessionStorage.binnenzak_open`.
 *
 * Waarom sessionStorage en niet de URL: zo komt er geen document-ID in de adresbalk, de
 * geschiedenis of een request naar de hosting (bunny.md §6: elke URL is een vast bestand).
 *
 * Elke waarde in sessionStorage is onbetrouwbare invoer (elk script op de origin kan ze zetten):
 * alleen exact `{ "app": <eigen app-ID>, "key": <UUID> }` telt. Een UUID als key, zodat er ook door
 * een bug geen titel of naam door kan. De sleutel wordt vóór de controle verwijderd, zodat een
 * waarde nooit twee keer gebruikt wordt (ook niet na herladen).
 *
 * In de modus `shared` bestaat er geen recente lijst en dus geen overdracht (ADR-0007, B-01).
 */
import type { DeviceMode } from './devicePolicy'
import { isUuid } from './envelope'

export const HANDOFF_KEY = 'binnenzak_open'

export interface Handoff {
  app: string
  key: string
}

const APP_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
/** Ruim boven `{"app":"<32>","key":"<36>"}`: alles daarboven is geen overdracht van de shell. */
const MAX_LENGTH = 128

export function writeHandoff(
  storage: Pick<Storage, 'setItem'> | undefined,
  handoff: Handoff,
  mode: DeviceMode,
): boolean {
  if (mode !== 'personal' || !storage) return false
  const app = handoff?.app
  const key = handoff?.key
  if (typeof app !== 'string' || !APP_PATTERN.test(app) || !isUuid(key)) return false
  try {
    // Alleen deze twee velden, opgebouwd uit gevalideerde waarden.
    storage.setItem(HANDOFF_KEY, JSON.stringify({ app, key }))
    return true
  } catch {
    return false
  }
}

/** Geeft de key voor `app`, of null. Verwijdert de sleutel altijd, ook als ze ongeldig is. */
export function takeHandoff(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | undefined,
  app: string,
  mode: DeviceMode,
): string | null {
  if (!storage) return null
  let raw: string | null
  try {
    raw = storage.getItem(HANDOFF_KEY)
    if (raw === null) return null
    storage.removeItem(HANDOFF_KEY)
  } catch {
    // Kan de sleutel niet weg, dan zou dezelfde overdracht bij elke start opnieuw gelden.
    return null
  }
  if (mode !== 'personal' || raw.length > MAX_LENGTH) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const keys = Object.keys(value).sort()
  if (keys.length !== 2 || keys[0] !== 'app' || keys[1] !== 'key') return null
  const v = value as Record<string, unknown>
  if (v.app !== app || !isUuid(v.key)) return null
  return v.key
}

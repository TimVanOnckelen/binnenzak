/*
 * Posities van de kaarten (bubbles) in het plan. Spec docs/specs/mindmap-bewerken.md §2 en §6.3.
 *
 * Puur: geen DOM, geen opslag, geen React. Elk pad dat een positie leest of schrijft (lezen van een
 * bestand, normalizePlanReport, de store-acties) gebruikt normalizePosition, zodat er maar één
 * regel is voor wat een geldige positie is.
 *
 * Privacy (ADR-0001): niets hier logt. Een positie is geen persoonsgegeven, maar de regel "nooit
 * veldwaarden in een log" blijft zo zonder uitzonderingen (spec §13).
 */
import { hasOwn, isObject, type JsonObject } from '@binnenzak/core'
import type { FamilyPlan, LifeAspect } from './types'

/**
 * Grenzen in werkvlak-eenheden (spec §2.2). Waarom begrensd: een vervalst bestand met `x: 1e308`
 * mag geen blad maken waar de afdruk of de PNG-export op vastloopt (spec §14 punt 2).
 */
export const POSITION_MIN = -5000
export const POSITION_MAX = 5000

export interface Position {
  x: number
  y: number
}

/** Alleen een echt, eindig getal. Waarom geen Number(v): "12" mag nooit stil een positie worden. */
const finiteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Afronden, dan klemmen (spec §2.3), en -0 wordt 0: één schrijfwijze in het bestand. */
const coordinate = (v: number): number => {
  const clamped = Math.min(POSITION_MAX, Math.max(POSITION_MIN, Math.round(v)))
  return clamped === 0 ? 0 : clamped
}

/**
 * Normaliseert een paar (spec §2.3). Geeft undefined ("geen positie") bij een ontbrekende, halve,
 * niet-numerieke of niet-eindige waarde. Waarom het paar samen valt: een halve positie heeft geen
 * betekenis, en x van de ene bron met y van een andere mag nooit ontstaan (spec §5).
 */
export function normalizePosition(x: unknown, y: unknown): Position | undefined {
  if (!finiteNumber(x) || !finiteNumber(y)) return undefined
  return { x: coordinate(x), y: coordinate(y) }
}

/* ---------- op de onbetrouwbare payload, vóór de schemacontrole ---------- */

/**
 * Normaliseert de posities van elk aspect, op elk niveau, in een payload uit een bestand.
 * Waarom vóór het schema (zoals dropUnsafePhoto): een plan met een rare positie opent dan, zonder
 * die positie, in plaats van "beschadigd" te heten (spec §2.3, §12).
 *
 * Puur: de invoer verandert niet. Zonder iets te wijzigen komt dezelfde referentie terug, zodat
 * een plan zonder posities ook echt onaangeroerd blijft. Bestaande velden houden hun plaats
 * (spread), onbekende velden blijven (ADR-0003 punt 5). Vreemde structuren (geen lijst, geen
 * object) blijven staan: daarover oordeelt het schema erna.
 *
 * Gelezen met hasOwn: een `__proto__`-sleutel uit JSON.parse is een eigen veld en wordt nooit
 * via het prototype een positie (spec §14 punt 3).
 */
export function normalizePayloadPositions(payload: JsonObject): JsonObject {
  const aspects = normalizeAspectList(payload.aspects)
  return aspects === payload.aspects ? payload : { ...payload, aspects }
}

function normalizeAspectList(list: unknown): unknown {
  if (!Array.isArray(list)) return list
  let changed = false
  const out = list.map((a) => {
    const next = normalizeAspectValue(a)
    if (next !== a) changed = true
    return next
  })
  return changed ? out : list
}

function normalizeAspectValue(a: unknown): unknown {
  if (!isObject(a)) return a
  const hasX = hasOwn(a, 'x')
  const hasY = hasOwn(a, 'y')
  let next: JsonObject = a
  if (hasX || hasY) {
    const p = normalizePosition(hasX ? a.x : undefined, hasY ? a.y : undefined)
    if (!p) {
      next = Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'x' && k !== 'y'))
    } else if (!Object.is(p.x, a.x) || !Object.is(p.y, a.y)) {
      next = { ...a, x: p.x, y: p.y }
    }
  }
  if (hasOwn(a, 'subAspects')) {
    const subs = normalizeAspectList(a.subAspects)
    if (subs !== a.subAspects) next = { ...next, subAspects: subs }
  }
  return next
}

/* ---------- recepten voor de store (spec §6.3), op een kopie van het plan ---------- */

/** Zoekt een aspect op elk niveau. De naamkaart is geen aspect en heeft dus nooit een positie. */
function findAnyAspect(list: LifeAspect[] | undefined, id: string): LifeAspect | undefined {
  for (const a of list ?? []) {
    if (a.id === id) return a
    const found = findAnyAspect(a.subAspects, id)
    if (found) return found
  }
  return undefined
}

/** Een sleutel met `undefined` (zoals normalizePlan ze zet) telt niet als positie. */
const hasPosition = (a: LifeAspect) => a.x !== undefined || a.y !== undefined

/**
 * Zet de positie van het aspect `id` (genormaliseerd). Geeft false als er niets verandert of het
 * aspect niet bestaat. Een niet-eindige waarde wordt "geen positie" (spec §13), dus wissen.
 */
export function setPositionIn(plan: FamilyPlan, id: string, x: number, y: number): boolean {
  const a = findAnyAspect(plan.aspects, id)
  if (!a) return false
  const p = normalizePosition(x, y)
  if (!p) return clearPositionIn(plan, id)
  if (a.x === p.x && a.y === p.y) return false
  a.x = p.x
  a.y = p.y
  return true
}

/** Wist de positie van één aspect. Geeft false als het geen positie had of niet bestaat. */
export function clearPositionIn(plan: FamilyPlan, id: string): boolean {
  const a = findAnyAspect(plan.aspects, id)
  if (!a || !hasPosition(a)) return false
  delete a.x
  delete a.y
  return true
}

/** Wist alle posities, op elk niveau ("Automatisch schikken"). Geeft false als er geen enkele was. */
export function clearAllPositionsIn(plan: FamilyPlan): boolean {
  let changed = false
  const walk = (list: LifeAspect[] | undefined) => {
    for (const a of list ?? []) {
      if (hasPosition(a)) {
        delete a.x
        delete a.y
        changed = true
      }
      walk(a.subAspects)
    }
  }
  walk(plan.aspects)
  return changed
}

/** Heeft minstens één aspect, op welk niveau ook, een positie? (Voor "Automatisch schikken", #131.) */
export const hasPositions = (plan: FamilyPlan): boolean => {
  const any = (list: LifeAspect[] | undefined): boolean => (list ?? []).some((a) => hasPosition(a) || any(a.subAspects))
  return any(plan.aspects)
}

import { FormatError } from './envelope'

/*
 * Migratierunner (ADR-0003 punt 4, spec §4).
 *
 * Elke app levert per versie één stap `n -> n+1`. De runner voert ze na elkaar uit tot de
 * huidige `schemaVersion`. Stappen zijn puur: geen DOM, geen netwerk, geen opslag, zodat ze in
 * tests en in een worker hetzelfde doen. Nieuwe id's komen uit `ctx.newId`, injecteerbaar voor
 * deterministische tests.
 */

export interface MigrationContext {
  newId: () => string
}

export type MigrationStep = (payload: unknown, ctx: MigrationContext) => unknown

/**
 * Brengt `payload` van `fromVersion` naar `toVersion`.
 * - `fromVersion === toVersion`: geeft de payload ongewijzigd terug (idempotent).
 * - Een hogere versie dan bekend: `nieuwere-payload`. De app opent zo'n bestand alleen-lezen
 *   en roept deze functie dan niet aan; de fout is een vangnet.
 * - Een ontbrekende stap: `ongeldig`, want dan kan de app de payload niet betrouwbaar lezen.
 *
 * Waarom een Map en geen object: een sleutel als `__proto__` of `constructor` kan dan nooit
 * per ongeluk een "stap" opleveren.
 */
export function runMigrations(
  steps: ReadonlyMap<number, MigrationStep>,
  fromVersion: number,
  toVersion: number,
  payload: unknown,
  ctx: MigrationContext,
): unknown {
  if (!Number.isInteger(fromVersion) || fromVersion < 1) throw new FormatError('ongeldig')
  if (fromVersion > toVersion) throw new FormatError('nieuwere-payload')
  let current = payload
  for (let v = fromVersion; v < toVersion; v++) {
    const step = steps.get(v)
    if (!step) throw new FormatError('ongeldig')
    current = step(current, ctx)
  }
  return current
}

/** Standaardbron voor nieuwe id's: WebCrypto. Geen eigen random (zie de regels voor kritieke issues). */
export const randomId = (): string => crypto.randomUUID()

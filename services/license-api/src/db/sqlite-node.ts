/*
 * SqlDriver op node:sqlite, voor de tests (#18, spec licentie-API §10). Ingebouwd in Node 22,
 * dus geen nieuwe dependency. Komt nooit in de bundel van het Edge Script (index.ts importeert
 * dit bestand niet; de Edge-runtime heeft geen node:sqlite).
 */
import { DatabaseSync } from 'node:sqlite'
import type { SqlDriver, SqlValue } from './repository'

export interface SqliteDriver extends SqlDriver {
  /** Alleen voor tests: rechtstreeks lezen, bv. om elke cel te doorzoeken (P1). */
  raw: DatabaseSync
}

export function createSqliteDriver(path = ':memory:'): SqliteDriver {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  // Eén transactie tegelijk: node:sqlite is synchroon, maar onze callbacks zijn async, en twee
  // requests mogen niet in elkaars transactie belanden. Binnen een transactie krijgt de callback
  // een eigen `tx`, waarvan `transaction` gewoon meedoet met de lopende transactie.
  let queue: Promise<unknown> = Promise.resolve()

  const all = async <T extends Record<string, SqlValue>>(sql: string, params: readonly SqlValue[] = []) =>
    db.prepare(sql).all(...params) as T[]
  const run = async (sql: string, params: readonly SqlValue[] = []) => ({ changes: Number(db.prepare(sql).run(...params).changes) })
  const tx: SqlDriver = { all, run, transaction: (fn) => fn(tx) }

  const driver: SqliteDriver = {
    raw: db,
    all,
    run,
    transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
      const next = queue.then(async () => {
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = await fn(tx)
          db.exec('COMMIT')
          return result
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      })
      queue = next.catch(() => {})
      return next
    },
  }
  return driver
}

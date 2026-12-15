/*
 * Migraties van het controlevlak (#18, spec licentie-API §5.1 en §5.5, T11).
 *
 * Regels, omdat een rollback de database niet terugzet (spec §8.2):
 * - alleen **additief**: nieuwe tabellen, kolommen of indexen. Nooit DROP of RENAME (de test T11
 *   controleert dat), zodat een oudere versie van de code met het nieuwere schema blijft werken;
 * - idempotent: `IF NOT EXISTS`, en `schema_migrations` houdt bij wat al toegepast is. Twee
 *   isolates die tegelijk starten, mogen dezelfde migratie dus allebei uitvoeren;
 * - een toegepaste migratie wordt nooit meer aangepast; een wijziging is een nieuwe versie.
 *
 * Privacy (ADR-0001, ADR-0005, spec §5.2): geen kolom voor namen, e-mailadressen, IP-adressen,
 * organisatienamen of facturatiegegevens. P2 bewaakt de kolomnamen, P1 de inhoud.
 */

export interface Migration {
  version: number
  statements: readonly string[]
}

export const SCHEMA_MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
) STRICT`

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS tenants (
        id                  TEXT PRIMARY KEY,
        provider            TEXT NOT NULL CHECK (provider IN ('entra')),
        external_tenant_id  TEXT NOT NULL,
        device_mode         TEXT NOT NULL DEFAULT 'personal' CHECK (device_mode IN ('personal', 'shared')),
        created_on          TEXT NOT NULL,
        contract_ended_on   TEXT,
        UNIQUE (provider, external_tenant_id)
      ) STRICT`,
      `CREATE TABLE IF NOT EXISTS subscriptions (
        id           TEXT PRIMARY KEY,
        tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        tier         TEXT NOT NULL,
        apps         TEXT NOT NULL,
        features     TEXT NOT NULL,
        starts_on    TEXT NOT NULL,
        ends_on      TEXT NOT NULL,
        status       TEXT NOT NULL CHECK (status IN ('actief', 'opgezegd')),
        invoice_ref  TEXT,
        CHECK (ends_on >= starts_on)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS subscriptions_tenant ON subscriptions (tenant_id, starts_on)`,
      `CREATE TABLE IF NOT EXISTS seats (
        id              TEXT PRIMARY KEY,
        tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id         TEXT NOT NULL,
        assigned_on     TEXT NOT NULL,
        last_active_on  TEXT NOT NULL,
        released_on     TEXT,
        UNIQUE (tenant_id, user_id)
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS seats_last_active ON seats (last_active_on)`,
      `CREATE TABLE IF NOT EXISTS audit_log (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        at               TEXT NOT NULL,
        actor_user_id    TEXT,
        action           TEXT NOT NULL CHECK (action IN ('seat-bezet', 'seat-vrijgegeven', 'seat-verwijderd')),
        seat_id          TEXT,
        subject_user_id  TEXT
      ) STRICT`,
      `CREATE INDEX IF NOT EXISTS audit_tenant_id ON audit_log (tenant_id, id)`,
      `CREATE INDEX IF NOT EXISTS audit_at ON audit_log (at)`,
      `CREATE TABLE IF NOT EXISTS rate_limits (
        bucket        TEXT NOT NULL,
        window_start  INTEGER NOT NULL,
        count         INTEGER NOT NULL,
        PRIMARY KEY (bucket, window_start)
      ) STRICT`,
    ],
  },
  {
    // #20, spec §5.1 en §5.2: een random sorteersleutel per auditregel. Waarom geen sortering op
    // `id`: de autoincrement-`id` verraadt de volgorde van de inserts, en dus wanneer een
    // `seat-bezet` (alleen de dag) tussen twee regels op de minuut viel. De sleutel zelf zet de
    // code bij elke insert (WebCrypto); bestaande en door oudere code geschreven regels vult de
    // code aan (repository `fillSortKeys`), niet de SQL: een migratie wijzigt nooit gegevens (T11),
    // en het is niet zeker dat Bunny Database `randomblob` heeft (open vraag 3).
    version: 2,
    statements: [
      `ALTER TABLE audit_log ADD COLUMN sort_key TEXT`,
      `CREATE INDEX IF NOT EXISTS audit_tenant_at ON audit_log (tenant_id, at, sort_key)`,
    ],
  },
]

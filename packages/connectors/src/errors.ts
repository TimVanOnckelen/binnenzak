/*
 * Fouten van de connectors.
 *
 * Privacy (ADR-0001): elke fout heeft een vaste `code` en een vaste boodschap. Nooit inhoud,
 * een bestandsnaam of de boodschap van een onderliggende fout: die komen in logs en
 * diagnoserapporten terecht. Een fout van de browser (QuotaExceededError, InvalidStateError…)
 * gaat door als StorageError met dezelfde `name`, zonder de oorspronkelijke boodschap.
 */

export type ConnectorErrorCode = 'conflict' | 'not-found' | 'permission' | 'aborted' | 'not-supported' | 'storage'

export class ConnectorError extends Error {
  readonly code: ConnectorErrorCode
  constructor(code: ConnectorErrorCode, name: string, message: string) {
    super(message)
    this.code = code
    this.name = name
  }
}

/** De versie in de opslag is niet die van `ifMatch` (of het document bestaat al bij aanmaken). */
export class ConflictError extends ConnectorError {
  constructor() {
    super('conflict', 'ConflictError', 'Het document is intussen elders gewijzigd.')
  }
}

export class NotFoundError extends ConnectorError {
  constructor() {
    super('not-found', 'NotFoundError', 'Het document bestaat niet (meer).')
  }
}

/** De gebruiker of de browser gaf geen toestemming om te lezen of te schrijven. */
export class PermissionError extends ConnectorError {
  constructor() {
    super('permission', 'PermissionError', 'Geen toestemming voor deze opslag.')
  }
}

/** De gebruiker annuleerde de kiezer. Geen fout om te melden. */
export class AbortError extends ConnectorError {
  constructor() {
    super('aborted', 'AbortError', 'Geannuleerd door de gebruiker.')
  }
}

export class NotSupportedError extends ConnectorError {
  constructor() {
    super('not-supported', 'NotSupportedError', 'Deze connector ondersteunt dat niet.')
  }
}

/** Een fout van de browseropslag, met alleen de naam van de oorspronkelijke fout. */
export class StorageError extends ConnectorError {
  constructor(name: string) {
    super('storage', name, 'De opslag gaf een fout.')
  }
}

export const isConnectorError = (e: unknown): e is ConnectorError => e instanceof ConnectorError

const SAFE_NAME = /^[A-Za-z]{1,64}$/

/**
 * Zet een willekeurige fout om naar een ConnectorError zonder boodschap. De naam blijft alleen
 * als die er als een gewone foutnaam uitziet: een eigen `name` kan in theorie inhoud bevatten.
 */
export function toConnectorError(e: unknown): ConnectorError {
  if (isConnectorError(e)) return e
  const name = (e as { name?: unknown } | null)?.name
  return new StorageError(typeof name === 'string' && SAFE_NAME.test(name) ? name : 'Error')
}

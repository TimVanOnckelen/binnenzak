/*
 * Opslag van het lopende plan in localStorage, en de eenmalige migratie van de oude sleutel
 * (spec docs/specs/bestandsformaat.md §5.1).
 *
 * Waarom een nieuwe sleutel: een teruggerolde oudere versie leest alleen `gezinsplan_autosave`.
 * Stond daar een envelop, dan las ze die als kapot plan en overschreef ze hem. Nu ziet ze
 * gewoon niets en begint ze leeg; er gaat niets verloren (risico aanvaard in het bouwplan).
 *
 * Waarom eerst wissen en dan schrijven: localStorage heeft een quota van ongeveer 5 miljoen
 * tekens per origin. Het oude plan en de envelop samen passen daar bij grote plannen niet in.
 * Mislukt het schrijven, dan zetten we de oorspronkelijke string terug, zodat er nooit iets
 * verloren gaat (spec §5.1 stap 4).
 *
 * Privacy (ADR-0001): we loggen alleen een fouttype of een foutcode, nooit inhoud. Een
 * SyntaxError van JSON.parse citeert een stuk van het plan.
 */
import { FormatError, isFormatError, type FormatErrorCode } from '@binnenzak/core'
import { openEnvelopeValue, openLegacyPlan, type OpenedPlan, type ReadOptions } from './gezinsplan'

export const DOCUMENT_KEY = 'gezinsplan_document'
export const LEGACY_KEY = 'gezinsplan_autosave'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type StartState =
  /** Niets bewaard (of alleen onleesbare oude inhoud, die blijft staan). */
  | { kind: 'empty' }
  | {
      kind: 'loaded'
      opened: OpenedPlan
      source: 'document' | 'legacy'
      /** false: de migratie kon niet bewaard worden; de oude sleutel staat er nog. */
      persisted: boolean
    }
  /**
   * Er staat een document dat deze versie niet mag overschrijven (nieuwere envelop, of
   * versleuteld vóór #12). De autosave moet uit blijven, anders is dat gegevensverlies.
   */
  | { kind: 'blocked'; code: FormatErrorCode; opened?: OpenedPlan }

/** Naam van een fout, zonder boodschap: DOMException is niet overal een Error-subklasse. */
export const errorName = (error: unknown): string => {
  if (isFormatError(error)) return error.code
  const name = (error as { name?: unknown } | null)?.name
  return typeof name === 'string' ? name : 'onbekende fout'
}

/** Codes waarbij het bewaarde document niet overschreven mag worden. */
const PROTECTED: ReadonlySet<FormatErrorCode> = new Set(['nieuwere-envelop', 'versleuteld'])

/**
 * Bewaart de envelop onder DOCUMENT_KEY. Staat de oude sleutel er nog (een eerdere migratie
 * mislukte), dan geldt dezelfde volgorde als bij de migratie: oud weg, nieuw schrijven, en bij
 * een fout het oude terug. Gooit de oorspronkelijke fout door (meestal QuotaExceededError).
 */
export function persistDocument(storage: StorageLike, json: string): void {
  const legacy = storage.getItem(LEGACY_KEY)
  if (legacy === null) {
    storage.setItem(DOCUMENT_KEY, json)
    return
  }
  storage.removeItem(LEGACY_KEY)
  try {
    storage.setItem(DOCUMENT_KEY, json)
  } catch (error) {
    try {
      storage.setItem(LEGACY_KEY, legacy)
    } catch (restoreError) {
      // Zou niet mogen: de ruimte kwam net vrij. Het plan staat dan alleen nog in het geheugen;
      // de UI meldt de mislukte autosave en vraagt om het als bestand te bewaren.
      console.error('Oude opslag terugzetten mislukt:', errorName(restoreError))
    }
    throw error
  }
}

export interface StartOptions extends ReadOptions {
  /** Schrijft een plan als envelop-tekst. Geïnjecteerd, zodat deze module de store niet kent. */
  serialize: (opened: OpenedPlan) => string
}

/**
 * Bepaalt bij de start welk plan de app toont (spec §5.1). Idempotent: na een geslaagde
 * migratie staat alleen DOCUMENT_KEY er nog, en doet een tweede start niets meer.
 */
export function startFromStorage(storage: StorageLike, opts: StartOptions): StartState {
  const doc = storage.getItem(DOCUMENT_KEY)
  if (doc !== null) {
    try {
      const opened = openEnvelopeValue(parseStored(doc), opts)
      // Een nieuwere schemaVersion: tonen mag, overschrijven niet (spec §4).
      if (opened.readOnly) return { kind: 'blocked', code: 'nieuwere-payload', opened }
      return { kind: 'loaded', opened, source: 'document', persisted: true }
    } catch (error) {
      const code = isFormatError(error) ? error.code : 'ongeldig'
      console.error('Kon het bewaarde plan niet laden:', errorName(error))
      if (PROTECTED.has(code)) return { kind: 'blocked', code }
      // Kapot of onleesbaar: niet te redden. We proberen nog de oude sleutel; anders begint de
      // app leeg en overschrijft de volgende autosave het kapotte document.
    }
  }

  const legacy = storage.getItem(LEGACY_KEY)
  if (legacy === null) return { kind: 'empty' }

  let opened: OpenedPlan
  try {
    opened = openLegacyPlan(parseStored(legacy), opts)
  } catch (error) {
    // Spec §5.1 stap 5: de oude inhoud blijft staan, misschien kan een mens ze nog redden.
    console.error('Kon het oude plan niet omzetten:', errorName(error))
    return { kind: 'empty' }
  }

  try {
    persistDocument(storage, opts.serialize(opened))
    return { kind: 'loaded', opened, source: 'legacy', persisted: true }
  } catch (error) {
    // persistDocument zette de oude sleutel al terug. Het plan blijft in het geheugen, en de
    // volgende start (of autosave) probeert opnieuw.
    console.error('Omzetten van het bewaarde plan mislukt:', errorName(error))
    return { kind: 'loaded', opened, source: 'legacy', persisted: false }
  }
}

function parseStored(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new FormatError('geen-json')
  }
}

/*
 * De parameter `?sessie=` na het einde van een sessie (#13, ADR-0007), gedeeld door Gezinsplan en
 * de launcher (#108, B-51).
 *
 * Na het wissen herlaadt Gezinsplan met deze parameter en toont "Je sessie is beëindigd".
 * - `afgemeld` (`?sessie=beeindigd`): "Afmelden en wissen", in dit of een ander tabblad. Alle
 *   open tabbladen van Gezinsplan zijn gewist.
 * - `tabblad` (`?sessie=tabblad`): alleen dit tabblad (inactiviteit, terug uit de
 *   back/forward-cache). Andere tabbladen wissen zich na hun eigen inactiviteit.
 * - `gedeeld` (`?sessie=gedeeld`): de licentie legde de modus `shared` op terwijl dit tabblad
 *   `personal` was (#19). Wat op het toestel stond, is gewist, ook in de andere tabbladen.
 * Waarom verschillende waarden: het scherm mag niet meer beloven dan er gebeurd is.
 *
 * Waarom in core (#108): de launcher stuurt oude links (`/?sessie=…`, van toen Gezinsplan op `/`
 * stond) door naar `/gezinsplan/`. Met één parser en één allowlist kan de launcher nooit een waarde
 * doorgeven die Gezinsplan niet kent, en kan geen vrije tekst uit de URL in een bestemming belanden.
 */

export type SessionEndReason = 'afgemeld' | 'tabblad' | 'gedeeld'
export const SESSION_ENDED_PARAM = 'sessie'

const REASON_VALUES: Readonly<Record<SessionEndReason, string>> = Object.freeze({ afgemeld: 'beeindigd', tabblad: 'tabblad', gedeeld: 'gedeeld' })

/** De allowlist van waarden, exact (hoofdlettergevoelig). */
export const SESSION_END_VALUES: readonly string[] = Object.freeze(Object.values(REASON_VALUES))

/** De relatieve URL van het eindscherm van een app (`./?sessie=…`). */
export const sessionEndedUrl = (reason: SessionEndReason = 'afgemeld') => `./?${SESSION_ENDED_PARAM}=${REASON_VALUES[reason]}`

/** De reden uit een querystring, of null als de waarde niet exact in de allowlist staat. */
export function sessionEndReason(search: string): SessionEndReason | null {
  const value = new URLSearchParams(search).get(SESSION_ENDED_PARAM)
  for (const reason of Object.keys(REASON_VALUES) as SessionEndReason[]) if (REASON_VALUES[reason] === value) return reason
  return null
}

/**
 * De waarde uit de allowlist die bij de querystring hoort, of null. Geeft altijd de constante uit
 * de allowlist terug, nooit de tekst uit de URL: wie de waarde verder gebruikt (een bestemming
 * opbouwen), werkt zo alleen met onze eigen tekst.
 */
export function sessionEndValue(search: string): string | null {
  const reason = sessionEndReason(search)
  return reason === null ? null : REASON_VALUES[reason]
}

export const isSessionEndedUrl = (search: string) => sessionEndReason(search) !== null

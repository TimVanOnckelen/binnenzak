/*
 * Doorverwijzing van oude links met `?sessie=` (#108, B-51, shell.md §1.3).
 *
 * Tot #108 stond Gezinsplan op `/` en herlaadde het na het wissen in de modus `shared` naar
 * `./?sessie=<reden>`. Een tabblad met die oude build, of een bladwijzer, komt na de verhuizing dus
 * op `/?sessie=…`, waar nu de launcher staat. Zonder doorverwijzing zou het scherm "Je sessie is
 * beëindigd" niet meer verschijnen, en dat scherm zegt de begeleider dat er gewist is.
 *
 * Waarom zo streng (geen open redirect, B-51):
 * - alleen op `/` of `/index.html`, nooit op een ander pad;
 * - precies één parameter, `sessie`, precies één keer, met een waarde exact uit de allowlist van
 *   @binnenzak/core (dezelfde parser als Gezinsplan);
 * - de bestemming is altijd het vaste pad `/gezinsplan/?sessie=` plus de constante uit die
 *   allowlist, nooit tekst uit de URL. Een relatief pad met één `/` vooraan blijft altijd op
 *   dezelfde origin.
 * Puur, zonder DOM: testbaar met elk voorbeeld uit de spec (doorverwijzing.test.ts).
 */
import { SESSION_ENDED_PARAM, sessionEndValue } from '@binnenzak/core'

const DOEL = '/gezinsplan/'
const LAUNCHER_PADEN: ReadonlySet<string> = new Set(['/', '/index.html'])

export function sessieDoorverwijzing(pathname: string, search: string): string | null {
  if (!LAUNCHER_PADEN.has(pathname)) return null
  const params = new URLSearchParams(search)
  // Precies één parameter: met een extra parameter is het geen link die Gezinsplan zelf maakte.
  if ([...params.keys()].length !== 1) return null
  if (params.getAll(SESSION_ENDED_PARAM).length !== 1) return null
  const waarde = sessionEndValue(search)
  if (waarde === null) return null
  return `${DOEL}?${SESSION_ENDED_PARAM}=${waarde}`
}

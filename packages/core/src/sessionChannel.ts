/*
 * Het sessiekanaal tussen de tabbladen van een origin (#13, #19, #106, ADR-0007 §3, B-01).
 *
 * Gedeeld door Gezinsplan en de shell (#106): beide pagina's staan op dezelfde origin en wissen
 * dezelfde opslag, dus moeten ze naar dezelfde berichten luisteren. Waarom hier en niet in elke
 * app: twee kopieën van de parser lopen uiteen, en dan reageert het ene tabblad wel en het andere
 * niet op een escalatie naar `shared`.
 *
 * Alleen voor afmelden en de escalatie naar `shared`, nooit voor activiteit (B-46).
 * Waarom BroadcastChannel: het blijft binnen de browser en deze origin: geen netwerk, geen
 * CSP-uitzondering, en een bericht bevat geen inhoud, geen token, ID of naam.
 * Waarom geen storage-event als terugval: dat vraagt een schrijfactie in localStorage, en in de
 * modus `shared` staat daar niets. Alle browsers die binnenzak ondersteunt, kennen BroadcastChannel.
 */

/**
 * De naam van het kanaal. Historisch `gezinsplan-sessie` (#13); de shell luistert sinds #106 op
 * hetzelfde kanaal. Waarom de naam niet veranderen: een al open tabblad van een oudere versie
 * luistert nog op deze naam, en moet een escalatie of afmelding blijven horen.
 */
export const SESSION_CHANNEL = 'gezinsplan-sessie'
/** Een tabblad in `shared` meldde af: alle tabbladen in `shared` wissen en stoppen. */
export const SESSION_MSG_ENDED = 'beeindigd'
/** Een ander tabblad werd door de licentie `shared`: tabbladen in `personal` moeten ook wissen (#19). */
export const SESSION_MSG_SHARED = 'gedeeld'

/** Het deel van BroadcastChannel dat binnenzak gebruikt; injecteerbaar voor tests. */
export interface SessionChannel {
  onmessage: ((e: MessageEvent) => void) | null
  postMessage(message: unknown): void
  close(): void
}

/** Een browser-API opvragen kan zelf gooien (geblokkeerde cookies, onveilige context). */
function safe<T>(get: () => T): T | undefined {
  try {
    return get() ?? undefined
  } catch {
    return undefined
  }
}

export function openSessionChannel(): SessionChannel | undefined {
  return safe(() => (typeof BroadcastChannel === 'function' ? new BroadcastChannel(SESSION_CHANNEL) : undefined))
}

/**
 * Een bericht van een ander tabblad is onbetrouwbare invoer (elk script op deze origin kan het
 * sturen): alleen een gewoon object met exact één eigen sleutel `type` en de verwachte waarde telt.
 * Een vals bericht kan hoogstens een sessie beëindigen of naar `shared` zetten, wat de veilige kant
 * is; het kan nooit iets tonen of bewaren.
 */
function isExactMessage(data: unknown, type: string): boolean {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false
  const keys = Object.keys(data)
  return keys.length === 1 && keys[0] === 'type' && (data as { type: unknown }).type === type
}

export const isSessionEndedMessage = (data: unknown) => isExactMessage(data, SESSION_MSG_ENDED)

/**
 * Idem voor "de licentie legde `shared` op". Een vals bericht kan hoogstens dit tabblad naar
 * `shared` zetten en de lokale opslag wissen: de veilige kant voor de privacy. Een script op deze
 * origin kan dat ook rechtstreeks; de CSP laat geen scripts van elders toe.
 */
export const isSharedModeMessage = (data: unknown) => isExactMessage(data, SESSION_MSG_SHARED)

/** Een bericht naar de andere tabbladen. Faalt nooit: het wissen mag hier niet op vastlopen. */
export function postSessionMessage(
  type: typeof SESSION_MSG_ENDED | typeof SESSION_MSG_SHARED,
  openChannel: () => SessionChannel | undefined = openSessionChannel,
) {
  const channel = safe(openChannel)
  if (!channel) return
  try {
    channel.postMessage({ type })
  } catch {
    // Het wissen van dit tabblad mag hier nooit op vastlopen.
  } finally {
    // Berichten die al verstuurd zijn, komen ook na close aan.
    safe(() => channel.close())
  }
}

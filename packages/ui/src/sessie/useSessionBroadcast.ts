/*
 * Luisteren op het sessiekanaal tussen de tabbladen van deze origin (#13, #19, ADR-0007 §3;
 * #172 verhuisd uit Gezinsplan, deviceMode.ts).
 *
 * Waarom het kanaal nodig is: elk tabblad houdt zijn document in zijn eigen geheugen, en dat kan
 * wipeOrigin niet wissen. Activiteit gaat er nooit over (B-46). Het kanaal en de parser staan in
 * @binnenzak/core (sessionChannel.ts), gedeeld met de shell.
 */
import { useEffect, useRef } from 'react'
import { isSessionEndedMessage, isSharedModeMessage, openSessionChannel, type SessionChannel } from '@binnenzak/core'

/** Een browser-API opvragen kan zelf gooien (geblokkeerde cookies, onveilige context). */
function safe<T>(get: () => T): T | undefined {
  try {
    return get() ?? undefined
  } catch {
    return undefined
  }
}

/** Luistert op het sessiekanaal naar één soort bericht. */
function useChannelMessage(
  enabled: boolean,
  matches: (data: unknown) => boolean,
  onMessage: () => void,
  openChannel: () => SessionChannel | undefined,
) {
  const handlerRef = useRef(onMessage)
  useEffect(() => {
    handlerRef.current = onMessage
  }, [onMessage])
  const openRef = useRef(openChannel)
  const matchRef = useRef(matches)
  useEffect(() => {
    if (!enabled) return
    const channel = safe(openRef.current)
    if (!channel) return
    channel.onmessage = (e) => {
      if (matchRef.current(e.data)) handlerRef.current()
    }
    return () => {
      channel.onmessage = null
      safe(() => channel.close())
    }
  }, [enabled])
}

/**
 * Luistert naar "beëindigd" van een ander tabblad. `onEnded` moet dit tabblad wissen zonder het
 * bericht opnieuw uit te zenden (`announce: false`), anders kaatsen de tabbladen het rond.
 */
export function useSessionEndedBroadcast(
  enabled: boolean,
  onEnded: () => void,
  openChannel: () => SessionChannel | undefined = openSessionChannel,
) {
  useChannelMessage(enabled, isSessionEndedMessage, onEnded, openChannel)
}

/**
 * Luistert in de modus `personal` naar "de licentie legde `shared` op" van een ander tabblad.
 * Waarom: dit tabblad houdt anders zijn document in IndexedDB en zou het na het wissen door het
 * andere tabblad opnieuw bewaren. `onShared` moet zonder opnieuw uit te zenden wissen.
 */
export function useSharedModeBroadcast(
  enabled: boolean,
  onShared: () => void,
  openChannel: () => SessionChannel | undefined = openSessionChannel,
) {
  useChannelMessage(enabled, isSharedModeMessage, onShared, openChannel)
}

import { createContext, useContext } from 'react'

/*
 * Meldingen voor de gebruiker (vervangt window.alert, #4).
 *
 * Waarom geen window.alert: die blokkeert de pagina, is niet te stijlen volgens het design
 * system en verdwijnt zonder spoor. Een Notice blijft staan tot de gebruiker ze sluit, zodat
 * een melding over verwijderde of geweigerde inhoud niet onopgemerkt voorbijgaat.
 *
 * Privacy (ADR-0001): de tekst wordt alleen getoond, nooit gelogd of verstuurd. Zet er toch
 * geen inhoud uit het plan in (namen, tekst): een melding kan op een gedeeld scherm staan.
 */

export type NoticeTone = 'info' | 'warning' | 'error'

export interface NoticeInput {
  tone: NoticeTone
  text: string
  /** Met een vast id vervangt een nieuwe melding de vorige (bv. de groottewaarschuwing). */
  id?: string
  /**
   * Zet de focus meteen op de melding (en na sluiten terug). Alleen voor een fout die volgt op
   * een handeling van de gebruiker; nooit voor iets dat tijdens het typen kan opduiken.
   */
  focus?: boolean
  /**
   * Eén knop om meteen iets aan de melding te doen (bv. "Bewaar als nieuw bestand"). Een klik
   * is een gebruikersgebaar, zodat de knop een bestandskiezer mag openen. Sluit de melding niet
   * zelf: dat beslist de oproeper.
   */
  action?: NoticeAction
  /** Extra knoppen na `action` (bv. "Kopie verwijderen"), met dezelfde regels. */
  actions?: NoticeAction[]
}

export interface NoticeAction {
  label: string
  onSelect: () => void
}

export interface NoticeApi {
  /** Toont een melding. Een melding met een bestaand id wordt op haar plaats vervangen. */
  notify: (notice: NoticeInput) => void
  /** Haalt een melding weg zonder iets aan de focus te doen (voor meldingen die vanzelf kloppen of niet). */
  dismiss: (id: string) => void
  /**
   * Haalt een melding weg na een handeling van de gebruiker in die melding (bv. een actieknop
   * die slaagde). Stond de focus in de meldingen, dan gaat ze naar dezelfde plek als na de
   * sluitknop, in plaats van op <body> te vallen (WCAG 2.4.3).
   */
  close: (id: string) => void
}

export const NoticeContext = createContext<NoticeApi | null>(null)

export const useNotice = (): NoticeApi => {
  const ctx = useContext(NoticeContext)
  if (!ctx) throw new Error('useNotice must be used inside NoticeProvider')
  return ctx
}

/**
 * Waar de meldingen staan (#134). De provider maakt één houder voor de meldingenzone; de app zet
 * <NoticeSlot /> onder de header en de houder verhuist daarheen. Zonder slot (bv. op het
 * ontgrendelscherm) blijft ze bovenaan de pagina staan.
 */
export interface NoticeHost {
  /** Verhuis de meldingenzone naar de plek; geeft een functie die ze terugzet. */
  attach: (slot: HTMLElement) => () => void
}
export const NoticeHostContext = createContext<NoticeHost | null>(null)

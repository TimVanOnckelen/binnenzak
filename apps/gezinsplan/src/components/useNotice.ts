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
  action?: { label: string; onSelect: () => void }
}

export interface NoticeApi {
  notify: (notice: NoticeInput) => void
  dismiss: (id: string) => void
}

export const NoticeContext = createContext<NoticeApi | null>(null)

export const useNotice = (): NoticeApi => {
  const ctx = useContext(NoticeContext)
  if (!ctx) throw new Error('useNotice must be used inside NoticeProvider')
  return ctx
}

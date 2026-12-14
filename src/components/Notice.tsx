import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { NoticeContext, type NoticeApi, type NoticeInput, type NoticeTone } from './useNotice'

// Meer meldingen tegelijk worden onleesbaar; de oudste valt weg.
const MAX_VISIBLE = 3

interface ShownNotice extends NoticeInput {
  id: string
}

const TONE_LABEL: Record<NoticeTone, string> = { info: 'Info', warning: 'Let op', error: 'Fout' }

/** Eén melding. Alleen te sluiten door de gebruiker (WCAG 2.2.1: geen tijdslimiet). */
export function Notice({ tone, text, onClose }: { tone: NoticeTone; text: string; onClose: () => void }) {
  return (
    // Een fout onderbreekt de schermlezer (alert); info en waarschuwingen wachten beleefd (status).
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="notice-tone">{TONE_LABEL[tone]}</span>
      <span className="notice-text">{text}</span>
      <button
        type="button"
        className="icon-btn small"
        aria-label="Melding sluiten"
        onClick={onClose}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          }
        }}
      >
        ×
      </button>
    </div>
  )
}

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<ShownNotice[]>([])
  const counter = useRef(0)

  const notify = useCallback((n: NoticeInput) => {
    const id = n.id ?? `notice-${++counter.current}`
    setNotices((list) => [...list.filter((x) => x.id !== id), { ...n, id }].slice(-MAX_VISIBLE))
  }, [])

  const dismiss = useCallback((id: string) => setNotices((list) => list.filter((x) => x.id !== id)), [])

  const api: NoticeApi = useMemo(() => ({ notify, dismiss }), [notify, dismiss])

  return (
    <NoticeContext.Provider value={api}>
      {children}
      {/* Vaste plek, los van de rest van de layout, zodat een melding nooit inhoud verschuift. */}
      <div className="notices">
        {notices.map((n) => (
          <Notice key={n.id} tone={n.tone} text={n.text} onClose={() => dismiss(n.id)} />
        ))}
      </div>
    </NoticeContext.Provider>
  )
}

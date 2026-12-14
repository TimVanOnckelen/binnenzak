import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@binnenzak/ui'
import type { Comment, HistoryEntry } from '@binnenzak/core'
import { formatDate, formatTime, t } from '../i18n'
import type { FamilyPlan } from '../types'
import { nodeLabels } from '../format/gezinsplan'

/*
 * Zijpaneel met opmerkingen en geschiedenis (#24, architectuur §6.4 laag 1). Alles komt uit het
 * bestand zelf: er is geen server en geen gebruikersbeheer. De naam van de auteur typt de
 * gebruiker in (blijft in het geheugen), tot er aanmelden is.
 */

const COMMENT_MAX = 2000

export interface CommentsPanelProps {
  plan: FamilyPlan
  comments: Comment[]
  history: HistoryEntry[]
  author: string | null
  readOnly: boolean
  onAuthor: (name: string) => void
  onAdd: (nodeId: string, text: string) => void
  onResolve: (id: string, resolved: boolean) => void
  onClose: () => void
}

/** "14/12/2026 om 09:05" in de lokale tijd; een ongeldig tijdstip toont niets. */
function stamp(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? t('opmerkingen.wanneer', { datum: formatDate(d), tijd: formatTime(d) }) : ''
}

const who = (by: string | null) => by ?? t('opmerkingen.onbekend')

export function CommentsPanel({ plan, comments, history, author, readOnly, onAuthor, onAdd, onResolve, onClose }: CommentsPanelProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const labels = nodeLabels(plan)
  const targets: [string, string][] = [
    [plan.familyMember.id, plan.familyMember.name || t('opmerkingen.persoon')],
    ...flatAspects(plan.aspects).map((a): [string, string] => [a.id, a.title || t('reading.naamloos')]),
  ]
  const [nodeId, setNodeId] = useState(targets[0][0])
  const [text, setText] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(false)
  const target = targets.some(([id]) => id === nodeId) ? nodeId : targets[0][0]

  // Focus naar de kop bij openen, zodat toetsenbord en schermlezer het paneel vinden.
  useEffect(() => heading.current?.focus(), [])

  const shown = onlyOpen ? comments.filter((c) => !c.resolved) : comments
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    onAdd(target, text)
    setText('')
  }

  return (
    <aside
      className="side-panel"
      aria-labelledby={headingId}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div className="side-head">
        <h2 id={headingId} ref={heading} tabIndex={-1}>{t('opmerkingen.titel')}</h2>
        <Button variant="icon" aria-label={t('opmerkingen.sluiten')} onClick={onClose}>×</Button>
      </div>

      <label className="field">
        <span>{t('opmerkingen.jouwNaam')}</span>
        <input type="text" value={author ?? ''} maxLength={100} autoComplete="off" onChange={(e) => onAuthor(e.target.value)} />
      </label>
      <p className="muted small">{t('opmerkingen.naamUitleg')}</p>

      {!readOnly && (
        <form className="comment-form" onSubmit={submit}>
          <label className="field">
            <span>{t('opmerkingen.bij')}</span>
            <select value={target} onChange={(e) => setNodeId(e.target.value)}>
              {targets.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('opmerkingen.nieuw')}</span>
            <textarea value={text} rows={3} maxLength={COMMENT_MAX} onChange={(e) => setText(e.target.value)} />
          </label>
          <Button type="submit" variant="primary" disabled={!text.trim()}>{t('opmerkingen.plaatsen')}</Button>
        </form>
      )}

      <section aria-labelledby={`${headingId}-lijst`}>
        <h3 id={`${headingId}-lijst`}>{t('opmerkingen.lijst', { n: comments.length })}</h3>
        <label className="check">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          <span>{t('opmerkingen.alleenOpen')}</span>
        </label>
        {shown.length === 0 ? (
          <p className="muted">{t('opmerkingen.geen')}</p>
        ) : (
          <ul className="comment-list">
            {shown.map((c) => {
              const label = labels.get(c.nodeId)
              return (
                <li key={c.id} className={c.resolved ? 'comment resolved' : 'comment'}>
                  <p className="comment-meta">
                    <strong>{who(c.by)}</strong> · <time dateTime={c.at}>{stamp(c.at)}</time>
                  </p>
                  <p className="comment-node muted small">{label === undefined ? t('opmerkingen.onderdeelWeg') : t('opmerkingen.overOnderdeel', { naam: label || t('reading.naamloos') })}</p>
                  <p className="comment-text">{c.text}</p>
                  {c.resolved && <p className="small">{t('opmerkingen.opgelost')}</p>}
                  {!readOnly && (
                    <Button variant="link" inline onClick={() => onResolve(c.id, !c.resolved)}>
                      {c.resolved ? t('opmerkingen.heropenen') : t('opmerkingen.oplossen')}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${headingId}-geschiedenis`}>
        <h3 id={`${headingId}-geschiedenis`}>{t('geschiedenis.titel')}</h3>
        {history.length === 0 ? (
          <p className="muted">{t('geschiedenis.leeg')}</p>
        ) : (
          // Nieuwste bovenaan; in het bestand staat de oudste eerst.
          <ol className="timeline" reversed>
            {[...history].reverse().map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <time dateTime={e.at}>{stamp(e.at)}</time>
                <span>{who(e.by)}: {e.summary}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </aside>
  )
}

function flatAspects(aspects: FamilyPlan['aspects']): FamilyPlan['aspects'] {
  return aspects.flatMap((a) => [a, ...flatAspects(a.subAspects ?? [])])
}

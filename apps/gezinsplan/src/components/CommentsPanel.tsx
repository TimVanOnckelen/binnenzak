import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Button } from '@binnenzak/ui'
import type { Comment, HistoryEntry } from '@binnenzak/core'
import { formatDate, formatTime, t } from '../i18n'
import type { FamilyPlan } from '../types'
import { nodeLabels } from '../format/gezinsplan'

/*
 * Zijpaneel met opmerkingen en geschiedenis (#24, architectuur §6.4 laag 1). Alles komt uit het
 * bestand zelf: er is geen server en geen gebruikersbeheer. De naam van de auteur typt de
 * gebruiker in, tot er aanmelden is. Het invulveld onthouden we niet, maar de naam gaat wel mee in
 * het document (en dus in de autosave); de uitleg onder het veld zegt dat eerlijk (ADR-0001).
 *
 * Het paneel staat in de paginaflow naast het plan, niet als zwevende laag: een vaste laag lag
 * over de werkbalk en het plan, en een element met focus erachter was dan onzichtbaar
 * (WCAG 2.4.11, 1.4.10). Daarom ook geen modale focusval: de rest blijft gewoon bruikbaar.
 */

const COMMENT_MAX = 2000

export interface CommentsPanelProps {
  plan: FamilyPlan
  comments: Comment[]
  history: HistoryEntry[]
  author: string | null
  readOnly: boolean
  /** Gedeeld toestel (ADR-0007): het plan, en dus ook de naam, blijft alleen in het geheugen. */
  shared: boolean
  /** Knop die het paneel opende; krijgt de focus terug bij sluiten (WCAG 2.4.3). */
  returnFocusRef?: RefObject<HTMLElement | null>
  /** Alleen voor tests: start met het filter op openstaande opmerkingen. */
  initialOnlyOpen?: boolean
  onAuthor: (name: string) => void
  onAdd: (nodeId: string, text: string) => void
  onResolve: (id: string, resolved: boolean) => void
  onDelete: (id: string) => void
  onClose: () => void
}

/** "14/12/2026 om 09:05" in de lokale tijd; een ongeldig tijdstip toont niets. */
function stamp(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? t('opmerkingen.wanneer', { datum: formatDate(d), tijd: formatTime(d) }) : ''
}

const who = (by: string | null) => by ?? t('opmerkingen.onbekend')

export function CommentsPanel({
  plan, comments, history, author, readOnly, shared, returnFocusRef, initialOnlyOpen = false, onAuthor, onAdd, onResolve, onDelete, onClose,
}: CommentsPanelProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const labels = nodeLabels(plan)
  const targets: [string, string][] = [
    [plan.familyMember.id, plan.familyMember.name || t('opmerkingen.persoon')],
    ...flatAspects(plan.aspects).map((a): [string, string] => [a.id, a.title || t('reading.naamloos')]),
  ]
  const [nodeId, setNodeId] = useState(targets[0][0])
  const [text, setText] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(initialOnlyOpen)
  // Opmerking waarvan het verwijderen nog bevestigd moet worden (geen window.confirm: dat is niet te stijlen of te testen).
  const [confirming, setConfirming] = useState<string | null>(null)
  // Statusregio (WCAG 4.1.3): plaatsen en oplossen veranderen de lijst stil, dus zeggen we het.
  // De regio blijft altijd in de DOM (een nieuwe regio wordt vaak niet voorgelezen). Een harde
  // spatie die om de beurt meekomt, maakt dezelfde melding twee keer na elkaar toch een wijziging.
  const [status, setStatus] = useState<{ text: string; n: number }>({ text: '', n: 0 })
  const say = (text: string) => setStatus((s) => ({ text, n: s.n + 1 }))
  // Focus die na een render naar de lijstkop moet: de knop met focus verdween uit de lijst.
  // Een ref en geen state: het oplossen zelf zorgt al voor een nieuwe render.
  const focusListNext = useRef(false)
  useEffect(() => {
    if (!focusListNext.current) return
    focusListNext.current = false
    listHeading.current?.focus()
  })
  // Na 'Annuleren' verdwijnt het bevestigingsblok met de knop die focus had; de focus moet terug
  // naar 'Verwijderen' van dezelfde opmerking, anders valt ze op <body> (WCAG 2.4.3, 2.4.7).
  const focusDeleteNext = useRef<string | null>(null)
  useEffect(() => {
    const id = focusDeleteNext.current
    if (id === null) return
    focusDeleteNext.current = null
    document.getElementById(id)?.focus()
  })
  const cancel = (c: Comment) => {
    focusDeleteNext.current = `${headingId}-del-${c.id}`
    setConfirming(null)
  }
  const target = targets.some(([id]) => id === nodeId) ? nodeId : targets[0][0]

  const remove = (c: Comment) => {
    onDelete(c.id)
    setConfirming(null)
    say(t('opmerkingen.statusVerwijderd'))
    // De knop met focus verdwijnt uit de lijst: de focus naar de kop van de lijst (WCAG 2.4.3).
    focusListNext.current = true
  }

  // Focus naar de kop bij openen, zodat toetsenbord en schermlezer het paneel vinden.
  useEffect(() => heading.current?.focus(), [])

  const shown = onlyOpen ? comments.filter((c) => !c.resolved) : comments
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    onAdd(target, text)
    setText('')
    say(t('opmerkingen.statusGeplaatst'))
  }
  const toggle = (c: Comment) => {
    const resolved = !c.resolved
    onResolve(c.id, resolved)
    say(t(resolved ? 'opmerkingen.statusOpgelost' : 'opmerkingen.statusHeropend'))
    // Met het filter verdwijnt de opgeloste opmerking, en daarmee de knop met focus: zet de focus
    // bewust op de kop van de lijst in plaats van ze op <body> te laten vallen (WCAG 2.4.3).
    if (resolved && onlyOpen) focusListNext.current = true
  }
  // Focus terug naar de opener vóór het paneel verdwijnt, anders valt ze op <body> (WCAG 2.4.3).
  const close = () => {
    returnFocusRef?.current?.focus()
    onClose()
  }

  return (
    <aside
      className="side-panel"
      aria-labelledby={headingId}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
    >
      <div className="side-head">
        <h2 id={headingId} ref={heading} tabIndex={-1}>{t('opmerkingen.titel')}</h2>
        <Button variant="icon" aria-label={t('opmerkingen.sluiten')} onClick={close}>×</Button>
      </div>

      <label className="field">
        <span>{t('opmerkingen.jouwNaam')}</span>
        {/*
          Waarom niet altijd autocomplete="name" (WCAG 1.3.5): op een gedeeld toestel (ADR-0007)
          mag de browser de naam niet in zijn autofillgegevens bewaren of die van een vorige
          begeleider voorstellen. Dat wissen we bij afmelden niet. Daar weegt ADR-0007 zwaarder;
          docs/it/gedeeld-toestel.md belooft IT ook autocomplete="off" in die modus.
        */}
        <input type="text" value={author ?? ''} maxLength={100} autoComplete={shared ? 'off' : 'name'} onChange={(e) => onAuthor(e.target.value)} />
      </label>
      <p className="muted small">{t(shared ? 'opmerkingen.naamUitlegGedeeld' : 'opmerkingen.naamUitleg')}</p>
      <p className="sr-only" role="status">{status.text}{status.n % 2 ? '\u00a0' : ''}</p>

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
            <textarea
              value={text}
              rows={3}
              maxLength={COMMENT_MAX}
              autoComplete="off"
              aria-describedby={`${headingId}-teken`}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <p id={`${headingId}-teken`} className="muted small">{t('opmerkingen.teken', { n: COMMENT_MAX - text.length, max: COMMENT_MAX })}</p>
          {/* Alleen bij de limiet een melding voor schermlezers; een teller bij elk teken zou storen. */}
          <p className="sr-only" role="status">{text.length >= COMMENT_MAX ? t('opmerkingen.tekenLimiet', { max: COMMENT_MAX }) : ''}</p>
          <Button type="submit" variant="primary" disabled={!text.trim()} aria-describedby={text.trim() ? undefined : `${headingId}-uitleg`}>{t('opmerkingen.plaatsen')}</Button>
          {!text.trim() && <p id={`${headingId}-uitleg`} className="muted small">{t('opmerkingen.uitlegPlaatsen')}</p>}
        </form>
      )}

      <section aria-labelledby={`${headingId}-lijst`}>
        <h3 id={`${headingId}-lijst`} ref={listHeading} tabIndex={-1}>{t('opmerkingen.lijst', { n: comments.length })}</h3>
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
              const metaId = `${headingId}-c-${c.id}`
              return (
                <li key={c.id} className={c.resolved ? 'comment resolved' : 'comment'}>
                  <p className="comment-meta" id={metaId}>
                    <strong>{who(c.by)}</strong> · <time dateTime={c.at}>{stamp(c.at)}</time>
                  </p>
                  <p className="comment-node muted small">{label === undefined ? t('opmerkingen.onderdeelWeg') : t('opmerkingen.overOnderdeel', { naam: label || t('reading.naamloos') })}</p>
                  <p className="comment-text">{c.text}</p>
                  {c.resolved && <p className="small">{t('opmerkingen.opgelost')}</p>}
                  {!readOnly && (
                    // Elke knop heeft dezelfde zichtbare tekst; de beschrijving zegt bij welke
                    // opmerking ze hoort (WCAG 2.4.6). Geen `inline`: die haalt de opvulling weg
                    // en daarmee het tikdoel van 24 px (WCAG 2.5.8).
                    <Button variant="link" className="comment-action" aria-describedby={metaId} onClick={() => toggle(c)}>
                      {c.resolved ? t('opmerkingen.heropenen') : t('opmerkingen.oplossen')}
                    </Button>
                  )}
                  {!readOnly && label === undefined && <p className="muted small">{t('opmerkingen.weesUitleg')}</p>}
                  {!readOnly && (confirming === c.id ? (
                    <div role="group" aria-label={t('opmerkingen.verwijderGroep')} aria-describedby={`${c.id}-bevestig`} className="comment-confirm">
                      <p className="small" id={`${c.id}-bevestig`}>{t('opmerkingen.verwijderBevestig')}</p>
                      <Button variant="danger" autoFocus aria-describedby={metaId} onClick={() => remove(c)}>{t('opmerkingen.verwijderJa')}</Button>
                      <Button variant="link" className="comment-action" onClick={() => cancel(c)}>{t('opmerkingen.verwijderNee')}</Button>
                    </div>
                  ) : (
                    <Button id={`${headingId}-del-${c.id}`} variant="link" className="comment-action" aria-describedby={metaId} onClick={() => setConfirming(c.id)}>{t('opmerkingen.verwijderen')}</Button>
                  ))}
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
                {/* Eerst wie en wat, dan wanneer: zo leest een schermlezer de regel logisch. */}
                <span>{who(e.by)}: {e.summary}</span>
                <time dateTime={e.at}>{stamp(e.at)}</time>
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

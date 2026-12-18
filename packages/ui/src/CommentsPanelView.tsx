/*
 * Zijpaneel met opmerkingen en geschiedenis (#24 in Gezinsplan; #178 verhuisd naar @binnenzak/ui,
 * B-61: geen gekopieerde code tussen apps). Zoals de andere views van dit pakket heeft het geen
 * eigen zinnen: alle teksten komen van de app (`texts`), net als de lijst met onderdelen
 * (`targets`) en het label van een onderdeel (`nodeLabel`). Zo weet dit pakket niets van het
 * inhoudsmodel van een app.
 *
 * Alles komt uit het document zelf: er is geen server en geen gebruikersbeheer. De naam van de
 * auteur typt de gebruiker in, tot er aanmelden is. Het invulveld onthouden we niet, maar de naam
 * gaat wel mee in het document (en dus in de lokale opslag); de uitleg onder het veld zegt dat
 * eerlijk (ADR-0001).
 *
 * Privacy: opmerkingen, namen en labels zijn React-tekst, nooit HTML (spec signaleringsplan §10).
 * Het label van een onderdeel (bv. een fasenaam) staat alleen op het scherm; het komt nooit in de
 * geschiedenis, een log of het diagnoserapport.
 *
 * Het paneel staat in de paginaflow naast het plan, niet als zwevende laag: een vaste laag lag
 * over de werkbalk en het plan, en een element met focus erachter was dan onzichtbaar
 * (WCAG 2.4.11, 1.4.10). Daarom ook geen modale focusval: de rest blijft gewoon bruikbaar.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Button } from './Button'

export const COMMENT_MAX = 2000

/** Een opmerking zoals het paneel ze toont (de vorm van `Comment` in @binnenzak/core). */
export interface PanelComment {
  id: string
  nodeId: string
  by: string | null
  at: string
  text: string
  resolved: boolean
}

/** Een geschiedenisregel zoals het paneel ze toont (de vorm van `HistoryEntry` in @binnenzak/core). */
export interface PanelHistoryEntry {
  by: string | null
  at: string
  summary: string
}

export interface CommentsPanelTexts {
  title: string
  close: string
  yourName: string
  nameHelp: string
  nameHelpShared: string
  target: string
  newComment: string
  place: string
  list: (n: number) => string
  onlyOpen: string
  none: string
  unknownAuthor: string
  about: (label: string) => string
  nodeGone: string
  unnamed: string
  resolved: string
  resolve: string
  reopen: string
  statusPlaced: string
  statusResolved: string
  statusReopened: string
  statusDeleted: string
  delete: string
  deleteGroup: string
  deleteConfirm: string
  deleteYes: string
  deleteNo: string
  orphanHelp: string
  placeHelp: string
  charsLeft: (n: number, max: number) => string
  charLimit: (max: number) => string
  historyTitle: string
  historyEmpty: string
}

export interface CommentsPanelViewProps {
  texts: CommentsPanelTexts
  /** De onderdelen waarbij een opmerking kan, in de volgorde van het plan: [id, label]. Minstens één. */
  targets: [string, string][]
  /**
   * Het label van een onderdeel voor de lijst: `undefined` als het niet meer in het plan staat (een
   * weesopmerking), `''` als het geen naam heeft.
   */
  nodeLabel: (nodeId: string) => string | undefined
  /** Datum en tijd als tekst; een ongeldig tijdstip geeft ''. */
  stamp: (iso: string) => string
  comments: PanelComment[]
  history: PanelHistoryEntry[]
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

export function CommentsPanelView({
  texts, targets, nodeLabel, stamp, comments, history, author, readOnly, shared, returnFocusRef, initialOnlyOpen = false,
  onAuthor, onAdd, onResolve, onDelete, onClose,
}: CommentsPanelViewProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const who = (by: string | null) => by ?? texts.unknownAuthor
  const [nodeId, setNodeId] = useState(targets[0]?.[0] ?? '')
  const [text, setText] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(initialOnlyOpen)
  // Opmerking waarvan het verwijderen nog bevestigd moet worden (geen window.confirm: dat is niet te stijlen of te testen).
  const [confirming, setConfirming] = useState<string | null>(null)
  // Statusregio (WCAG 4.1.3): plaatsen en oplossen veranderen de lijst stil, dus zeggen we het.
  // De regio blijft altijd in de DOM (een nieuwe regio wordt vaak niet voorgelezen). Een harde
  // spatie die om de beurt meekomt, maakt dezelfde melding twee keer na elkaar toch een wijziging.
  const [status, setStatus] = useState<{ text: string; n: number }>({ text: '', n: 0 })
  const say = (message: string) => setStatus((s) => ({ text: message, n: s.n + 1 }))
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
  const cancel = (c: PanelComment) => {
    focusDeleteNext.current = `${headingId}-del-${c.id}`
    setConfirming(null)
  }
  const target = targets.some(([id]) => id === nodeId) ? nodeId : (targets[0]?.[0] ?? '')

  const remove = (c: PanelComment) => {
    onDelete(c.id)
    setConfirming(null)
    say(texts.statusDeleted)
    // De knop met focus verdwijnt uit de lijst: de focus naar de kop van de lijst (WCAG 2.4.3).
    focusListNext.current = true
  }

  // Focus naar de kop bij openen, zodat toetsenbord en schermlezer het paneel vinden.
  useEffect(() => heading.current?.focus(), [])

  const shown = onlyOpen ? comments.filter((c) => !c.resolved) : comments
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || !target) return
    onAdd(target, text)
    setText('')
    say(texts.statusPlaced)
  }
  const toggle = (c: PanelComment) => {
    const resolved = !c.resolved
    onResolve(c.id, resolved)
    say(resolved ? texts.statusResolved : texts.statusReopened)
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
        <h2 id={headingId} ref={heading} tabIndex={-1}>{texts.title}</h2>
        <Button variant="icon" aria-label={texts.close} onClick={close}>×</Button>
      </div>

      <label className="field">
        <span>{texts.yourName}</span>
        {/*
          Waarom niet altijd autocomplete="name" (WCAG 1.3.5): op een gedeeld toestel (ADR-0007)
          mag de browser de naam niet in zijn autofillgegevens bewaren of die van een vorige
          begeleider voorstellen. Dat wissen we bij afmelden niet. Daar weegt ADR-0007 zwaarder;
          docs/it/gedeeld-toestel.md belooft IT ook autocomplete="off" in die modus.
        */}
        <input type="text" value={author ?? ''} maxLength={100} autoComplete={shared ? 'off' : 'name'} onChange={(e) => onAuthor(e.target.value)} />
      </label>
      <p className="muted small">{shared ? texts.nameHelpShared : texts.nameHelp}</p>
      <p className="sr-only" role="status">{status.text}{status.n % 2 ? '\u00a0' : ''}</p>

      {!readOnly && (
        <form className="comment-form" onSubmit={submit}>
          <label className="field">
            <span>{texts.target}</span>
            <select value={target} onChange={(e) => setNodeId(e.target.value)}>
              {targets.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{texts.newComment}</span>
            <textarea
              value={text}
              rows={3}
              maxLength={COMMENT_MAX}
              autoComplete="off"
              aria-describedby={`${headingId}-teken`}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <p id={`${headingId}-teken`} className="muted small">{texts.charsLeft(COMMENT_MAX - text.length, COMMENT_MAX)}</p>
          {/* Alleen bij de limiet een melding voor schermlezers; een teller bij elk teken zou storen. */}
          <p className="sr-only" role="status">{text.length >= COMMENT_MAX ? texts.charLimit(COMMENT_MAX) : ''}</p>
          <Button type="submit" variant="primary" disabled={!text.trim()} aria-describedby={text.trim() ? undefined : `${headingId}-uitleg`}>{texts.place}</Button>
          {!text.trim() && <p id={`${headingId}-uitleg`} className="muted small">{texts.placeHelp}</p>}
        </form>
      )}

      <section aria-labelledby={`${headingId}-lijst`}>
        <h3 id={`${headingId}-lijst`} ref={listHeading} tabIndex={-1}>{texts.list(comments.length)}</h3>
        <label className="check">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          <span>{texts.onlyOpen}</span>
        </label>
        {shown.length === 0 ? (
          <p className="muted">{texts.none}</p>
        ) : (
          <ul className="comment-list">
            {shown.map((c) => {
              const label = nodeLabel(c.nodeId)
              const metaId = `${headingId}-c-${c.id}`
              return (
                <li key={c.id} className={c.resolved ? 'comment resolved' : 'comment'}>
                  <p className="comment-meta" id={metaId}>
                    <strong>{who(c.by)}</strong> · <time dateTime={c.at}>{stamp(c.at)}</time>
                  </p>
                  <p className="comment-node muted small">{label === undefined ? texts.nodeGone : texts.about(label || texts.unnamed)}</p>
                  <p className="comment-text">{c.text}</p>
                  {c.resolved && <p className="small">{texts.resolved}</p>}
                  {!readOnly && (
                    // Elke knop heeft dezelfde zichtbare tekst; de beschrijving zegt bij welke
                    // opmerking ze hoort (WCAG 2.4.6). Geen `inline`: die haalt de opvulling weg
                    // en daarmee het tikdoel van 24 px (WCAG 2.5.8).
                    <Button variant="link" className="comment-action" aria-describedby={metaId} onClick={() => toggle(c)}>
                      {c.resolved ? texts.reopen : texts.resolve}
                    </Button>
                  )}
                  {!readOnly && label === undefined && <p className="muted small">{texts.orphanHelp}</p>}
                  {!readOnly && (confirming === c.id ? (
                    <div role="group" aria-label={texts.deleteGroup} aria-describedby={`${c.id}-bevestig`} className="comment-confirm">
                      <p className="small" id={`${c.id}-bevestig`}>{texts.deleteConfirm}</p>
                      <Button variant="danger" autoFocus aria-describedby={metaId} onClick={() => remove(c)}>{texts.deleteYes}</Button>
                      <Button variant="link" className="comment-action" onClick={() => cancel(c)}>{texts.deleteNo}</Button>
                    </div>
                  ) : (
                    <Button id={`${headingId}-del-${c.id}`} variant="link" className="comment-action" aria-describedby={metaId} onClick={() => setConfirming(c.id)}>{texts.delete}</Button>
                  ))}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${headingId}-geschiedenis`}>
        <h3 id={`${headingId}-geschiedenis`}>{texts.historyTitle}</h3>
        {history.length === 0 ? (
          <p className="muted">{texts.historyEmpty}</p>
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

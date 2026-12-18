/*
 * Het kaartmenu (#222, B-54, mindmap-bewerken.md §6.4): één knop ⋯ bij een item of een fase, met daaronder
 * een gewoon knoppenpaneel (geen ARIA-rol `menu`, dus geen belofte van pijltjestoetsen die niet gehouden
 * wordt; de pijltjes werken toch, als gemak). Het paneel staat direct na de knop in de DOM, zodat Tab erin
 * loopt. Openen zet de focus niet in het paneel.
 *
 * Sluiten (de focus volgt §6.5): Escape of een keuze brengt de focus terug op de knop; Tab uit het paneel of
 * een klik erbuiten laat de focus waar hij heen ging. Een keuze met `blijfOpen` (Omhoog, Omlaag) laat het
 * paneel open en zet de focus terug op dezelfde knop, ook als het item in de DOM verhuisde.
 * Een grensknop is `aria-disabled` en blijft focusbaar; een klik doet dan niets.
 * Een knop met `sub` opent een tweede paneel (de tonen, de bestemmingen) met "Terug" bovenaan.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { t } from '../i18n'

export interface MenuActie {
  id: string
  label: string
  onSelect?: () => void
  /** Een klik op een uitgeschakelde keuze: zeg waarom (bv. een melding). */
  onUit?: () => void
  /** Zichtbaar uitgeschakeld maar focusbaar (`aria-disabled`). */
  uit?: boolean
  gevaar?: boolean
  /** Het paneel blijft open en de focus op deze knop (verplaatsen in stappen). */
  blijfOpen?: boolean
  /** Een tweede paneel met deze keuzes. */
  sub?: MenuActie[]
  /** Uitleg bij een uitgeschakelde keuze; gekoppeld met `aria-describedby`. */
  uitleg?: string
  /** Bij een keuzelijst: dit is de huidige keuze. */
  gekozen?: boolean
}

interface Props {
  /** Toegankelijke naam van de knop, bv. "Kaartmenu voor Wat helpt, item 2". */
  knopLabel: string
  acties: MenuActie[]
  /** Alleen-lezen: de knop is uitgeschakeld. */
  uit?: boolean
  knopId?: string
  className?: string
}

export function Kaartmenu({ knopLabel, acties, uit = false, knopId, className }: Props) {
  const [open, setOpen] = useState(false)
  const [sub, setSub] = useState<string | null>(null)
  const wortel = useRef<HTMLDivElement>(null)
  const knop = useRef<HTMLButtonElement>(null)
  const paneelId = useId()
  const basis = knopId ?? paneelId

  const sluit = (naarKnop: boolean) => {
    setOpen(false)
    setSub(null)
    if (naarKnop) knop.current?.focus()
  }

  // Buiten het menu klikken sluit het; de focus gaat dan waar de klik hem heen brengt.
  useEffect(() => {
    if (!open) return
    const buiten = (e: Event) => {
      if (wortel.current && e.target instanceof Node && !wortel.current.contains(e.target)) {
        setOpen(false)
        setSub(null)
      }
    }
    document.addEventListener('pointerdown', buiten)
    return () => document.removeEventListener('pointerdown', buiten)
  }, [open])

  const knoppen = () => [...(wortel.current?.querySelectorAll<HTMLButtonElement>(`#${CSS.escape(paneelId)} button`) ?? [])]

  const opToets = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      // Het binnenste open onderdeel sluit: niet ook de bewerkmodus of een dialoog eronder.
      e.preventDefault()
      e.stopPropagation()
      sluit(true)
      return
    }
    if (!open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    const lijst = knoppen()
    const nu = lijst.indexOf(document.activeElement as HTMLButtonElement)
    if (nu < 0) return
    e.preventDefault()
    lijst[(nu + (e.key === 'ArrowDown' ? 1 : -1) + lijst.length) % lijst.length]?.focus()
  }

  const kies = (a: MenuActie) => {
    if (a.sub) {
      setSub(a.id)
      // Het eerste paneel verdwijnt: de focus naar de eerste keuze van het nieuwe paneel.
      setTimeout(() => knoppen()[1]?.focus(), 0)
      return
    }
    if (a.uit) {
      a.onUit?.()
      return
    }
    const id = `${basis}-${a.id}`
    if (a.blijfOpen) {
      a.onSelect?.()
      // Het item kan in de DOM verhuisd zijn: de focus expliciet terugzetten (WCAG 2.4.3).
      queueMicrotask(() => setTimeout(() => document.getElementById(id)?.focus(), 0))
      return
    }
    sluit(true)
    a.onSelect?.()
  }

  const toon = sub === null ? acties : (acties.find((a) => a.id === sub)?.sub ?? acties)

  return (
    <div className={['kmenu', className].filter(Boolean).join(' ')} ref={wortel} onKeyDown={opToets}
      onBlur={(e) => {
        // De focus verlaat het hele menu (Tab naar buiten): sluiten, zonder de focus te verplaatsen.
        if (open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false)
          setSub(null)
        }
      }}
    >
      <button
        ref={knop}
        id={knopId}
        type="button"
        className="kmenu-knop"
        disabled={uit}
        aria-label={knopLabel}
        aria-expanded={open}
        aria-controls={paneelId}
        onClick={() => (open ? sluit(false) : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !uit) {
            e.preventDefault()
            setOpen(true)
            setTimeout(() => knoppen()[0]?.focus(), 0)
          }
        }}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div id={paneelId} className="kmenu-paneel" role="group" aria-label={knopLabel}>
          {sub !== null && (
            <button type="button" className="kmenu-item kmenu-terug" onClick={() => { setSub(null); setTimeout(() => document.getElementById(`${basis}-${sub}`)?.focus(), 0) }}>
              <span aria-hidden="true">‹ </span>{t('editor.menuTerug')}
            </button>
          )}
          {toon.map((a) => (
            <button
              key={a.id}
              id={`${basis}-${a.id}`}
              type="button"
              className={['kmenu-item', a.gevaar && 'kmenu-gevaar', a.gekozen && 'kmenu-gekozen'].filter(Boolean).join(' ')}
              aria-disabled={a.uit || undefined}
              aria-describedby={a.uitleg ? `${basis}-${a.id}-uitleg` : undefined}
              aria-pressed={a.gekozen === undefined ? undefined : a.gekozen}
              onClick={() => kies(a)}
            >
              {a.label}
              {a.sub && <span aria-hidden="true" className="kmenu-pijl"> ›</span>}
              {a.uitleg && <span id={`${basis}-${a.id}-uitleg`} className="kmenu-uitleg">{a.uitleg}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

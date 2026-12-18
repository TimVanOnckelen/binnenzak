/*
 * De menubalk van de app (#222, B-70): Bestand, Bewerken, Weergave en Hulp, met in elk menu de
 * functies die eerst als rij knoppen boven het plan stonden. Een menu is een "disclosure": een knop met
 * `aria-expanded` die een paneel met gewone knoppen toont. Geen ARIA-rol `menu`, dus geen belofte van
 * pijltjestoetsen die niet gehouden wordt; de pijltjes werken toch, als gemak.
 *
 * Het paneel staat altijd in de DOM en is met CSS verborgen als het dicht is (`display: none`): dan zit
 * het ook niet in de toegankelijkheidsboom of in de tabvolgorde. Een knop die een dialoog opent of een
 * actie uitvoert, sluit het menu en zet de focus terug op de menuknop; een knop met `data-blijf-open`
 * (ongedaan maken en opnieuw) laat het menu open, zodat de focus niet op een verborgen knop valt.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'

export interface MenuDef {
  id: string
  label: string
  inhoud: ReactNode
}

interface Props {
  label: string
  menus: MenuDef[]
  /** De knop van elk menu, zodat de app de focus erheen kan terugbrengen na een dialoog. */
  knopRefs?: Record<string, RefObject<HTMLButtonElement | null>>
}

const ITEMS = 'button:not(:disabled)'

export function Menubalk({ label, menus, knopRefs }: Props) {
  const [open, setOpen] = useState<string | null>(null)
  const nav = useRef<HTMLElement>(null)
  const eigen = useRef(new Map<string, HTMLButtonElement>())

  const sluit = (naarKnop: boolean) => {
    const id = open
    setOpen(null)
    if (naarKnop && id) eigen.current.get(id)?.focus()
  }

  // Buiten het menu klikken sluit het; de focus gaat dan waar de klik hem heen brengt.
  useEffect(() => {
    if (!open) return
    const buiten = (e: Event) => {
      if (nav.current && e.target instanceof Node && !nav.current.contains(e.target)) setOpen(null)
    }
    document.addEventListener('pointerdown', buiten)
    return () => document.removeEventListener('pointerdown', buiten)
  }, [open])

  const paneelKnoppen = (id: string) => [...(nav.current?.querySelectorAll<HTMLButtonElement>(`#menu-${id} ${ITEMS}`) ?? [])]

  const opKnopToets = (e: KeyboardEvent, id: string) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(id)
      // Het paneel is al in de DOM; de focus gaat na het tonen naar de eerste knop.
      setTimeout(() => paneelKnoppen(id)[0]?.focus(), 0)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const i = menus.findIndex((m) => m.id === id)
      const volgende = menus[(i + (e.key === 'ArrowRight' ? 1 : menus.length - 1)) % menus.length]!
      e.preventDefault()
      eigen.current.get(volgende.id)?.focus()
      if (open) setOpen(volgende.id)
    }
  }

  const opPaneelToets = (e: KeyboardEvent, id: string) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      sluit(true)
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const knoppen = paneelKnoppen(id)
    const nu = knoppen.indexOf(document.activeElement as HTMLButtonElement)
    const naar = e.key === 'Home' ? 0 : e.key === 'End' ? knoppen.length - 1 : (nu + (e.key === 'ArrowDown' ? 1 : -1) + knoppen.length) % knoppen.length
    e.preventDefault()
    knoppen[naar]?.focus()
  }

  return (
    <nav
      className="menubalk"
      aria-label={label}
      ref={nav}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) sluit(true)
      }}
      onBlur={(e) => {
        // De focus verlaat het hele menu (Tab naar buiten): sluiten, zonder de focus te verplaatsen.
        if (open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setOpen(null)
      }}
    >
      {menus.map((m) => (
        <div key={m.id} className="menu">
          <button
            type="button"
            className="menu-knop"
            aria-expanded={open === m.id}
            aria-controls={`menu-${m.id}`}
            ref={(el) => {
              if (el) eigen.current.set(m.id, el)
              else eigen.current.delete(m.id)
              const r = knopRefs?.[m.id]
              if (r) r.current = el
            }}
            onClick={() => setOpen((o) => (o === m.id ? null : m.id))}
            onKeyDown={(e) => opKnopToets(e, m.id)}
          >
            {m.label}
          </button>
          <div
            id={`menu-${m.id}`}
            className={open === m.id ? 'menu-paneel menu-open' : 'menu-paneel'}
            role="group"
            aria-label={m.label}
            onKeyDown={(e) => opPaneelToets(e, m.id)}
            onClick={(e) => {
              const knop = (e.target as HTMLElement).closest('button')
              if (!knop || knop.hasAttribute('data-blijf-open')) return
              // Eerst de focus terug, dan pas de gevolgen van de klik (een dialoog neemt de focus zelf).
              sluit(true)
            }}
          >
            {m.inhoud}
          </div>
        </div>
      ))}
    </nav>
  )
}

/*
 * Slepen in de matrix (#222, B-53, B-54): items tussen cellen en fasen (rijen) herordenen met muis,
 * pen en touch, met pointer events. Eén code voor alle drie: het ingebouwde HTML5-slepen werkt niet op
 * touch. Het handvat is een knop (`touch-action: none` in de CSS), zodat de pagina bij slepen niet scrolt.
 *
 * Slepen is nooit de enige weg (WCAG 2.5.7): elk item heeft ook het menu "Verplaatsen", en een fase
 * heeft "Omhoog" en "Omlaag". Dit bestand kent geen plan en geen inhoud; het meldt alleen waar iets
 * landt, en de editor past het plan aan. Niets verlaat de browser.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Lijst } from '../format/types'

export type SleepSoort = 'item' | 'fase'

/** Waar het gesleepte ding landt. `index` is de plek in de lijst zonder het gesleepte item zelf. */
export type SleepDoel =
  | { soort: 'item'; faseId: string; lijst: Lijst; index: number }
  | { soort: 'fase'; positie: number }

export interface SleepActief {
  soort: SleepSoort
  id: string
}

/** Pas vanaf zoveel pixels is een aanraking slepen en geen tik. */
export const SLEEP_DREMPEL = 6

const midden = (el: Element) => {
  const r = el.getBoundingClientRect()
  return r.top + r.height / 2
}

/** Het doel onder de aanwijzer, of null buiten elke cel of rij. Puur DOM-lezen, geen inhoud. */
export function doelBijPunt(soort: SleepSoort, id: string, x: number, y: number): SleepDoel | null {
  if (soort === 'item') {
    const elementen = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(x, y) : []
    let cel: HTMLElement | null = null
    for (const el of elementen) {
      cel = el.closest<HTMLElement>('[data-cel]')
      if (cel) break
    }
    if (!cel?.dataset.fase || !cel.dataset.lijst) return null
    const items = [...cel.querySelectorAll<HTMLElement>('[data-item-id]')].filter((li) => li.dataset.itemId !== id)
    return { soort: 'item', faseId: cel.dataset.fase, lijst: cel.dataset.lijst as Lijst, index: items.filter((li) => midden(li) < y).length }
  }
  const rijen = [...document.querySelectorAll<HTMLElement>('[data-fase-rij]')]
  return { soort: 'fase', positie: rijen.filter((rij) => midden(rij) < y).length }
}

interface Opties {
  uitgeschakeld: boolean
  /** Het doel is gekozen en losgelaten. */
  onDrop: (actief: SleepActief, doel: SleepDoel) => void
}

export interface SleepHandvat {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void
}

export function useSleep({ uitgeschakeld, onDrop }: Opties) {
  const [actief, setActief] = useState<SleepActief | null>(null)
  const [doel, setDoel] = useState<SleepDoel | null>(null)
  const sessie = useRef<{ actief: SleepActief; x: number; y: number; bezig: boolean; pointerId: number } | null>(null)
  const net = useRef(false)
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  }, [onDrop])

  const stop = useCallback(() => {
    sessie.current = null
    setActief(null)
    setDoel(null)
  }, [])

  // Escape breekt het slepen af, ook met de muis in de hand.
  useEffect(() => {
    if (!actief) return
    const toets = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      net.current = true
      setTimeout(() => (net.current = false), 0)
      stop()
    }
    document.addEventListener('keydown', toets)
    return () => document.removeEventListener('keydown', toets)
  }, [actief, stop])

  const handvat = useCallback(
    (soort: SleepSoort, id: string): SleepHandvat => ({
      onPointerDown: (e) => {
        if (uitgeschakeld || (e.pointerType === 'mouse' && e.button !== 0)) return
        sessie.current = { actief: { soort, id }, x: e.clientX, y: e.clientY, bezig: false, pointerId: e.pointerId }
        // Alle volgende bewegingen komen bij het handvat, ook buiten zijn rand.
        e.currentTarget.setPointerCapture?.(e.pointerId)
      },
      onPointerMove: (e) => {
        const s = sessie.current
        if (!s || s.pointerId !== e.pointerId) return
        if (!s.bezig) {
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < SLEEP_DREMPEL) return
          s.bezig = true
          setActief(s.actief)
        }
        setDoel(doelBijPunt(s.actief.soort, s.actief.id, e.clientX, e.clientY))
      },
      onPointerUp: (e) => {
        const s = sessie.current
        if (!s || s.pointerId !== e.pointerId) return
        e.currentTarget.releasePointerCapture?.(e.pointerId)
        if (s.bezig) {
          // De klik die op het loslaten volgt, is geen tik op het handvat.
          net.current = true
          setTimeout(() => (net.current = false), 0)
          const d = doelBijPunt(s.actief.soort, s.actief.id, e.clientX, e.clientY)
          if (d) drop.current(s.actief, d)
        }
        stop()
      },
      onPointerCancel: () => stop(),
    }),
    [uitgeschakeld, stop],
  )

  /** Is dit klikken het gevolg van een sleep? Dan niets doen. */
  const wasSleep = useCallback(() => net.current, [])

  return { actief, doel, handvat, wasSleep }
}

export type Sleep = ReturnType<typeof useSleep>

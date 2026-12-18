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

/** Binnen zoveel pixels van de rand van het beeld scrolt de pagina mee tijdens het slepen. */
export const AUTOSCROLL_RAND = 56
/** Bij `prefers-reduced-motion`: een vaste stap, en niet vloeiend maar op een trager ritme. */
export const AUTOSCROLL_STAP_VAST = 48
export const AUTOSCROLL_MAX = 18

/**
 * Hoeveel pixels er scrolt (negatief is omhoog) als de aanwijzer op hoogte `y` staat in een gebied van
 * `boven` tot `onder`. Puur rekenen. Vloeiend: sneller naarmate de aanwijzer dichter bij de rand komt.
 */
export function autoscrollStap(y: number, boven: number, onder: number, reduced: boolean): number {
  const naarBoven = AUTOSCROLL_RAND - (y - boven)
  const naarOnder = AUTOSCROLL_RAND - (onder - y)
  const sterkte = (afstand: number) => (reduced ? AUTOSCROLL_STAP_VAST : Math.max(1, Math.round((Math.min(afstand, AUTOSCROLL_RAND) / AUTOSCROLL_RAND) * AUTOSCROLL_MAX)))
  if (naarBoven > 0) return -sterkte(naarBoven)
  if (naarOnder > 0) return sterkte(naarOnder)
  return 0
}

const wilMinderBeweging = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** De dichtstbijzijnde scrollende ouder, of null als de pagina zelf scrolt. */
function scrollOuder(el: Element | null): HTMLElement | null {
  for (let o = el?.parentElement ?? null; o && o !== document.body && o !== document.documentElement; o = o.parentElement) {
    const oy = getComputedStyle(o).overflowY
    if ((oy === 'auto' || oy === 'scroll') && o.scrollHeight > o.clientHeight) return o
  }
  return null
}

/** Is er tekst geselecteerd? Dan is een klik het einde van het selecteren en opent hij niets. */
export function heeftTekstselectie(): boolean {
  return (globalThis.getSelection?.()?.toString() ?? '') !== ''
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
  const ruststand = useRef<(() => void) | null>(null)
  const laatste = useRef<{ x: number; y: number; el: HTMLElement | null }>({ x: 0, y: 0, el: null })
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  }, [onDrop])

  /** Stop de eerstvolgende klik (capture-fase, vóór React) en ruim zichzelf op. Ook weg bij de volgende pointerdown. */
  const slikKlik = useCallback(() => {
    ruststand.current?.()
    net.current = true
    const op = () => {
      document.removeEventListener('click', klik, true)
      document.removeEventListener('pointerdown', op, true)
      net.current = false
      ruststand.current = null
    }
    const klik = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
      op()
    }
    document.addEventListener('click', klik, true)
    document.addEventListener('pointerdown', op, true)
    ruststand.current = op
  }, [])
  useEffect(() => () => ruststand.current?.(), [])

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
      slikKlik()
      stop()
    }
    document.addEventListener('keydown', toets)
    return () => document.removeEventListener('keydown', toets)
  }, [actief, stop, slikKlik])

  // Autoscroll: zolang er gesleept wordt en de aanwijzer bij de rand staat.
  useEffect(() => {
    if (!actief) return
    const reduced = wilMinderBeweging()
    const id = setInterval(() => {
      const { x, y, el } = laatste.current
      const ouder = scrollOuder(el)
      const r = ouder?.getBoundingClientRect()
      const boven = Math.max(0, r?.top ?? 0)
      const onder = Math.min(window.innerHeight, r?.bottom ?? window.innerHeight)
      const dy = autoscrollStap(y, boven, onder, reduced)
      if (!dy) return
      if (ouder) ouder.scrollTop += dy
      else window.scrollBy(0, dy)
      setDoel(doelBijPunt(actief.soort, actief.id, x, y))
    }, reduced ? 250 : 16)
    return () => clearInterval(id)
  }, [actief])

  const handvat = useCallback(
    (soort: SleepSoort, id: string): SleepHandvat => ({
      onPointerDown: (e) => {
        if (uitgeschakeld || (e.pointerType === 'mouse' && e.button !== 0)) return
        sessie.current = { actief: { soort, id }, x: e.clientX, y: e.clientY, bezig: false, pointerId: e.pointerId }
        // Alle volgende bewegingen komen bij het handvat, ook buiten zijn rand.
        e.currentTarget.setPointerCapture?.(e.pointerId)
        laatste.current = { x: e.clientX, y: e.clientY, el: e.currentTarget }
      },
      onPointerMove: (e) => {
        const s = sessie.current
        if (!s || s.pointerId !== e.pointerId) return
        if (!s.bezig) {
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < SLEEP_DREMPEL) return
          s.bezig = true
          setActief(s.actief)
        }
        laatste.current = { x: e.clientX, y: e.clientY, el: e.currentTarget }
        setDoel(doelBijPunt(s.actief.soort, s.actief.id, e.clientX, e.clientY))
      },
      onPointerUp: (e) => {
        const s = sessie.current
        if (!s || s.pointerId !== e.pointerId) return
        e.currentTarget.releasePointerCapture?.(e.pointerId)
        if (s.bezig) {
          // De klik die op het loslaten volgt, is geen tik op het handvat.
          slikKlik()
          const d = doelBijPunt(s.actief.soort, s.actief.id, e.clientX, e.clientY)
          if (d) drop.current(s.actief, d)
        }
        stop()
      },
      onPointerCancel: () => stop(),
    }),
    [uitgeschakeld, stop, slikKlik],
  )

  /** Is dit klikken het gevolg van een sleep? Dan niets doen. */
  const wasSleep = useCallback(() => net.current, [])

  return { actief, doel, handvat, wasSleep }
}

export type Sleep = ReturnType<typeof useSleep>

import { Button } from '@binnenzak/ui'
import { t, useLocale } from '../i18n'
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FiArrowDown, FiArrowLeft, FiArrowRight, FiArrowUp, FiMinimize, FiMove, FiZoomIn, FiZoomOut } from 'react-icons/fi'
import { toPng, toSvg } from 'html-to-image'
import { buildDossierPdf, dossierTransform, MIN_READABLE_PT, sheetOps, smallestTextSize } from '@binnenzak/export'
import { fontEmbedCSS } from '@binnenzak/ui'
import { bestandsBasis, download } from '../views/exportWeergave'
import type { Detail, FamilyPlan, LifeAspect, PageOrientation, PageSize } from '../types'
import { localizeQrAlts } from '../types/planDSL'
import { isSafeImageDataUrl, sanitizeHtml } from '../sanitize'
import { findAspect, pageSizeMm } from '../model'
import { useIsPhone } from '../useIsPhone'
import { keepActiveLineInView } from '../keepInView'
import { hasPositions, type Position } from '../positions'
import { STEP, arrowDelta, dragPosition, passedThreshold, stepPosition, type Point } from '../mindmapDrag'
import { RichText } from './RichText'
import { CARD_W, SUB_W, computeLayout, type Frame, currentPosition, linkPath } from './mindmapLayout'
import { ZOOM_MAX, ZOOM_STEP, clampZoom, focusFraction, pinchZoom, scrollForFocus, touchDistance } from '../zoom'

/*
 * The printable plan. Cards are real HTML so their size is measured, not guessed;
 * a two-sided mind-map layout then places them without overlap:
 * domains alternate right/left of the name (clockwise), sub-parts sit further out.
 */

const INK = '#33334d'
const NAME_COLOR = '#7a1f3d'


const mixWithWhite = (hex: string, ratio: number): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#f4f4f4'
  const n = parseInt(m[1], 16)
  const mix = (c: number) => Math.round(c + (255 - c) * ratio).toString(16).padStart(2, '0')
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`
}

/*
 * Rich text of one detail or column, sanitized at render time (defence in depth, #51).
 * Memoized per piece of HTML: the preview re-renders on every keystroke, and re-sanitizing
 * plans with large embedded images each time makes typing sluggish (#4). A component per
 * detail gives one memo each without calling hooks in a loop.
 */
export function SafeHtml({ html }: { html: string }) {
  const locale = useLocale()
  // DOMPurify blijft de laatste stap vóór dangerouslySetInnerHTML (mXSS, ADR-0001, #51).
  // `locale` staat erin omdat de taal de alt-tekst van QR-codes bepaalt (localizeQrAlts leest ze).
  const clean = useMemo(() => {
    void locale
    return sanitizeHtml(localizeQrAlts(html))
  }, [html, locale])
  return <div className="pv-html" dangerouslySetInnerHTML={{ __html: clean }} />
}

const groupRows = (details: Detail[]) => {
  const rows: Detail[][] = []
  details.forEach((d) => {
    if (d.startNewRow === false && rows.length) rows[rows.length - 1].push(d)
    else rows.push([d])
  })
  return rows
}

/** Het plan met een tijdelijke positie voor één kaart: de toestand tijdens het slepen (spec §6.2: nog niet in de store). */
const withPosition = (plan: FamilyPlan, id: string, pos: Position): FamilyPlan => ({
  ...plan,
  aspects: plan.aspects.map((a) => ({
    ...(a.id === id ? { ...a, ...pos } : a),
    ...(a.subAspects ? { subAspects: a.subAspects.map((s) => (s.id === id ? { ...s, ...pos } : s)) } : {}),
  })),
})

/** Zes stippen: alleen een aanwijzerdoel, geen tabstop (spec §7.1). */
const GripIcon = () => (
  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false" fill="currentColor">
    {[3, 9].flatMap((x) => [2, 6, 10].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" />))}
  </svg>
)

/** Laat de aanwijzer los die de kaart vasthield. */
const endSession = (d: DragSession) => {
  try {
    d.element.releasePointerCapture(d.pointerId)
  } catch {
    // al losgelaten (bv. bij pointercancel)
  }
}

interface DragSession {
  id: string
  title: string
  pointerId: number
  startPointer: Point
  start: Position
  pos: Position
  frame: Frame
  /** Totale schaal van het blad op het scherm, bevroren bij het begin van de sleepbeweging. */
  scale: number
  moved: boolean
  element: HTMLElement
}

export interface PlanPreviewHandle {
  exportPng: () => Promise<void>
  exportSvg: () => Promise<void>
  /** PDF voor het dossier (#28): echte tekst, dezelfde indeling als het scherm, met datum, versie, auteur(s) en paginanummer. */
  /** Geeft de tekens terug die de PDF door een gelijkende letter verving (leeg: alles klopt). */
  /**
   * `undefined`: er was niets te exporteren (geen indeling of geen blad); de aanroeper meldt dat.
   * `tooSmall`: de kleinste tekst is kleiner dan `MIN_READABLE_PT`; de aanroeper waarschuwt, de export blijft mogelijk.
   * `onTooSmall` wordt aangeroepen vóór het bestand gedownload wordt.
   */
  exportPdf: (info: { authors: string[]; now?: Date; onTooSmall?: (pt: number) => void }) => Promise<{ replaced: string[]; tooSmall: boolean } | undefined>
  /** PNG data-url at print resolution, used for printing. */
  renderPng: () => Promise<string | null>
}


export const PlanPreview = forwardRef<
  PlanPreviewHandle,
  {
    plan: FamilyPlan
    pageSize: PageSize
    orientation: PageOrientation
    onSelect?: (aspectId: string) => void
    activeId?: string | null
    fit?: 'width' | 'contain'
    /** Alleen-lezen (licentie of nieuwere payload): geen slepen, geen pijltjes, geen verplaatsknoppen. */
    readOnly?: boolean
    /** Zet de positie van een kaart (store.setPosition). `coalesce`: toetsenbord en knoppen, één undo-stap per venster. */
    onMove?: (id: string, x: number, y: number, opts?: { coalesce?: boolean }) => void
    /** "Automatisch schikken": wist alle posities als één undo-stap (store.clearAllPositions). */
    onArrange?: () => void
    /** Bewerken in de bubble zelf (#132): de store-`update`. Zonder deze prop opent een klik `onSelect`. */
    onEdit?: (recipe: (draft: FamilyPlan) => void, key?: string) => void
  }
>(({ plan: storedPlan, pageSize, orientation, onSelect, activeId, fit = 'contain', readOnly = false, onMove, onArrange, onEdit }, ref) => {
  const isPhone = useIsPhone()
  // Tijdens het slepen staat de positie alleen hier; pas bij loslaten gaat ze één keer naar de store (#131).
  const [drag, setDrag] = useState<{ id: string; pos: Position; frame: Frame } | null>(null)
  const dragRef = useRef<DragSession | null>(null)
  const suppressClick = useRef(false)
  const [status, setStatus] = useState('')
  const [menuId, setMenuId] = useState<string | null>(null)
  // De kaart die in bewerkmodus staat (#132). UI-toestand, alleen in het geheugen.
  const [editId, setEditIdState] = useState<string | null>(null)
  const focusAfterClose = useRef<string | null>(null)
  const canEditAny = !!onEdit && !readOnly
  const plan = useMemo(() => (drag ? withPosition(storedPlan, drag.id, drag.pos) : storedPlan), [storedPlan, drag])
  const canMoveAny = !!onMove && !readOnly
  const canDrag = canMoveAny && !isPhone
  const sheetRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const scalerRef = useRef<HTMLDivElement>(null)
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({})
  const [scale, setScale] = useState(1)
  // Na een verplaatsing blijft de schaal staan tot de gebruiker opnieuw inpast ("Hele mindmap tonen" of
  // "Automatisch schikken"). Anders herberekent het inpassen de schaal zodra het blad groeit of krimpt, en
  // verspringt alles net na het loslaten.
  const [pinned, setPinned] = useState(false)
  // Extra zoom bovenop "past in het venster" (1). Boven 1 scrolt het venster, en slepen met een
  // vinger is dan gewoon scrollen (B-06, #16).
  const [zoom, setZoom] = useState(1)
  const focus = useRef<{ fx: number; fy: number; ox: number; oy: number } | null>(null)
  const page = pageSizeMm(pageSize, orientation)
  const layout = computeLayout(plan, sizes, page.w / page.h, drag?.frame)

  // Meet elke kaart na elke render, en opnieuw zodra een kaart zelf van grootte verandert (lettertype dat
  // laat laadt, tekst die later rendert, een venster dat versmalt). Alleen meten na een render laat de
  // schikking verouderd achter: de kaarten overlappen dan, of staan te ver uit elkaar (#133).
  const measure = useCallback(() => {
    const el = sheetRef.current
    if (!el) return
    const next: Record<string, { w: number; h: number }> = {}
    el.querySelectorAll<HTMLElement>('[data-measure]').forEach((node) => {
      // scrollHeight vangt inhoud op die buiten de gemeten rand valt.
      next[node.dataset.measure!] = { w: node.offsetWidth, h: Math.max(node.offsetHeight, Math.ceil(node.scrollHeight)) }
    })
    setSizes((sizes) => {
      const changed =
        Object.keys(next).length !== Object.keys(sizes).length ||
        Object.entries(next).some(([k, v]) => !sizes[k] || Math.abs(sizes[k].w - v.w) > 0.5 || Math.abs(sizes[k].h - v.h) > 0.5)
      return changed ? next : sizes
    })
  }, [])
  const measureObserver = useRef<ResizeObserver | null>(null)
  // Bewust zonder afhankelijkheden: draait na elke render.
  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = (measureObserver.current ??= new ResizeObserver(() => measure()))
    // observe() is idempotent: kaarten die erbij komen worden vanzelf opgenomen.
    sheetRef.current?.querySelectorAll<HTMLElement>('[data-measure]').forEach((node) => ro.observe(node))
  })
  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined
    fonts?.addEventListener?.('loadingdone', measure)
    return () => {
      fonts?.removeEventListener?.('loadingdone', measure)
      measureObserver.current?.disconnect()
      measureObserver.current = null
    }
  }, [measure])

  // Scale the sheet to fit the available space.
  useLayoutEffect(() => {
    const vp = viewportRef.current
    if (!vp || !layout) return
    const fitNow = () => {
      // Tijdens het slepen blijft de schaal staan: het blad groeit mee, maar de omrekening van
      // schermpixels naar werkvlak-eenheden moet gelijk blijven.
      if (dragRef.current?.moved || pinned) return
      // De marge rond het blad is de padding van het venster (app.css); zonder stylesheet (tests) 16 px rondom.
      const cs = getComputedStyle(vp)
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) || 32
      const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) || 32
      const sx = (vp.clientWidth - padX) / layout.width
      const sy = (vp.clientHeight - padY) / layout.height
      setScale(Math.max(0.1, fit === 'width' ? sx : Math.min(sx, sy)))
    }
    fitNow()
    const ro = new ResizeObserver(fitNow)
    ro.observe(vp)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the sheet size matters
  }, [layout?.width, layout?.height, fit, drag === null, pinned])

  /** Zoom naar `next`, met het punt (clientX, clientY) of anders het midden van het venster op zijn plaats. */
  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const vp = viewportRef.current
    const z = clampZoom(next)
    const scaler = scalerRef.current
    if (vp && scaler && layout) {
      const r = vp.getBoundingClientRect()
      const ox = at ? at.x - r.left : vp.clientWidth / 2
      const oy = at ? at.y - r.top : vp.clientHeight / 2
      // Ten opzichte van het scaler-element zelf, niet van een vaste marge: is de mindmap kleiner dan
      // het venster, dan staat ze gecentreerd en klopt "16 px marge" niet.
      const s = scaler.getBoundingClientRect()
      focus.current = { fx: focusFraction(r.left + ox, s.left, s.width), fy: focusFraction(r.top + oy, s.top, s.height), ox, oy }
    }
    setZoom(z)
  }
  const zoomRef = useRef(zoomTo)
  // eslint-disable-next-line react-hooks/refs -- 'laatste waarde'-ref voor handlers buiten de render
  zoomRef.current = zoomTo
  const zoomNow = useRef(zoom)
  // eslint-disable-next-line react-hooks/refs -- idem
  zoomNow.current = zoom

  // Na een zoom: houd het punt onder de vingers op zijn plaats.
  useLayoutEffect(() => {
    const vp = viewportRef.current
    const f = focus.current
    focus.current = null
    if (!vp || !f || !layout) return
    vp.scrollLeft = scrollForFocus(f.fx, layout.width * scale * zoom, f.ox - 16)
    vp.scrollTop = scrollForFocus(f.fy, layout.height * scale * zoom, f.oy - 16)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen na een zoomwijziging
  }, [zoom])

  // Knijpen met twee vingers. Eén vinger blijft gewoon scrollen (de browser doet dat zelf);
  // pas bij twee vingers nemen we het over. Een eigen luisteraar, niet via React: die is passief
  // en kan het scrollen van de pagina niet tegenhouden.
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    let start: { d: number; z: number } | null = null
    const pts = (e: TouchEvent) => [...e.touches].map((x) => ({ x: x.clientX, y: x.clientY }))
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return (start = null)
      const [a, b] = pts(e)
      start = { d: touchDistance(a, b), z: zoomNow.current }
    }
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return
      e.preventDefault()
      const [a, b] = pts(e)
      zoomRef.current(pinchZoom(start.z, start.d, touchDistance(a, b)), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    }
    const onEnd = () => (start = null)
    vp.addEventListener('touchstart', onStart, { passive: true })
    vp.addEventListener('touchmove', onMove, { passive: false })
    vp.addEventListener('touchend', onEnd, { passive: true })
    vp.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      vp.removeEventListener('touchstart', onStart)
      vp.removeEventListener('touchmove', onMove)
      vp.removeEventListener('touchend', onEnd)
      vp.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  const titleOf = (id: string): string => {
    for (const a of plan.aspects) {
      if (a.id === id) return a.title || t('domainEditor.domeinFallback')
      const s = a.subAspects?.find((x) => x.id === id)
      if (s) return s.title || t('preview.onderdeel')
    }
    return ''
  }

  /** Breekt een lopende sleepbeweging af: de kaart gaat terug, geen update, dus geen undo-stap (spec §6.2). */
  const cancelDragFn = useCallback(() => {
    const d = dragRef.current
    if (!d) return
    endSession(d)
    dragRef.current = null
    setDrag(null)
    if (d.moved) setStatus(t('planPreview.sleepAfgebroken', { titel: d.title }))
  }, [])

  const openEdit = (id: string) => {
    if (!canEditAny) return
    setEditIdState(id)
    // Na het renderen: de focus op het titelveld, cursor aan het einde (spec §6.5).
    requestAnimationFrame(() => {
      const input = host_().querySelector<HTMLInputElement>(`[data-card="${id}"] .pv-title-input`)
      if (!input) return
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    })
  }
  const host_ = () => sheetRef.current ?? document.body
  /** Sluit de bewerkmodus; wijzigingen staan al in de store. `refocus`: focus terug op de kaart (Escape, Klaar). */
  const closeEdit = (refocus: boolean) => {
    const id = editId
    if (!id) return
    if (refocus) focusAfterClose.current = id
    setEditIdState(null)
    if (refocus) setStatus(t('planPreview.klaarMelding', { titel: titleOf(id) }))
  }

  // Na sluiten met Escape of Klaar: de focus terug op de kaart.
  useEffect(() => {
    if (editId !== null || !focusAfterClose.current) return
    const id = focusAfterClose.current
    focusAfterClose.current = null
    sheetRef.current?.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus()
  }, [editId])

  // Een klik buiten de kaart sluit de bewerkmodus (de focus gaat daar naartoe waar de gebruiker klikte).
  useEffect(() => {
    if (!editId) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.(`[data-card="${editId}"]`)) setEditIdState(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [editId])

  // Tablet en smartphone (#133): het schermtoetsenbord krimpt het zichtbare deel. De actieve tekstregel blijft in beeld,
  // bij typen, bij focus en als het toetsenbord opent of sluit (visualViewport resize). Niet bij scroll of pan: de gebruiker moet weg kunnen scrollen.
  useEffect(() => {
    if (!editId) return
    let raf = 0
    const run = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const active = document.activeElement
        if (active && sheetRef.current?.querySelector(`[data-card="${editId}"]`)?.contains(active)) keepActiveLineInView()
      })
    }
    const vv = window.visualViewport
    document.addEventListener('focusin', run)
    document.addEventListener('input', run, true)
    vv?.addEventListener('resize', run)
    run()
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('focusin', run)
      document.removeEventListener('input', run, true)
      vv?.removeEventListener('resize', run)
    }
  }, [editId])

  // Wordt het plan alleen-lezen of verdwijnt de kaart, dan sluit de bewerkmodus.
  const editValid = editId !== null && canEditAny && !!findAspect(storedPlan, editId)
  useEffect(() => {
    if (editId !== null && !editValid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- afgeleide toestand van props (plan of readOnly)
      setEditIdState(null)
    }
  }, [editId, editValid])

  // Escape tijdens het slepen: de binnenste laag eerst (spec §6.4), en niets eronder reageert erop.
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancelDragFn()
    }
    window.addEventListener('keydown', onEsc, true)
    return () => window.removeEventListener('keydown', onEsc, true)
  }, [dragging, cancelDragFn])

  const onCardPointerDown = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (!canDrag || !layout || e.button !== 0 || !e.isPrimary) return
    const target = e.target as HTMLElement
    // In bewerkmodus verplaatst tekst selecteren de kaart niet: alleen de greep sleept nog (#132).
    if (editId === id && !target.closest('.pv-grip')) return
    if (target.closest('.pv-menu, .pv-menubtn')) return
    // Op touch en pen alleen via de greep (alleen die heeft touch-action: none): een vinger of pen elders op de kaart scrolt, zoals nu (spec §8.2).
    if (e.pointerType !== 'mouse' && !target.closest('.pv-grip')) return
    const start = currentPosition(plan, layout, id)
    if (!start) return
    dragRef.current = {
      id,
      title: titleOf(id),
      pointerId: e.pointerId,
      startPointer: { x: e.clientX, y: e.clientY },
      start,
      pos: start,
      frame: layout.frame,
      scale: scale * zoom,
      moved: false,
      element: e.currentTarget,
    }
    // Nog geen setPointerCapture: een klik op een link of knop in de kaartinhoud moet aankomen. De capture
    // volgt pas als de sleepdrempel gehaald is (onCardPointerMove).
  }
  const onCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    const now = { x: e.clientX, y: e.clientY }
    if (!d.moved) {
      if (!passedThreshold(d.startPointer, now)) return
      d.moved = true
      try {
        d.element.setPointerCapture(d.pointerId)
      } catch {
        // geen capture beschikbaar: de sleepbeweging werkt dan alleen zolang de aanwijzer op de kaart blijft
      }
    }
    d.pos = dragPosition(d.start, d.startPointer, now, d.scale)
    setDrag({ id: d.id, pos: d.pos, frame: d.frame })
  }
  const onCardPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    endSession(d)
    dragRef.current = null
    if (!d.moved) return
    // Een sleepbeweging is geen klik: zonder dit opent het loslaten het onderdeel.
    suppressClick.current = true
    setTimeout(() => (suppressClick.current = false), 0)
    setDrag(null)
    setPinned(true)
    if (d.pos.x === d.start.x && d.pos.y === d.start.y) return
    onMove?.(d.id, d.pos.x, d.pos.y)
    setStatus(t('planPreview.verplaatst', { titel: d.title }))
  }

  /** Verplaatsing met een pijltjestoets of verplaatsknop: samengevoegd tot één undo-stap per kaart en venster. */
  const moveBy = (id: string, delta: Point) => {
    if (!canMoveAny || !layout) return
    const from = currentPosition(plan, layout, id)
    if (!from) return
    const to = stepPosition(from, delta)
    if (to.x === from.x && to.y === from.y) return
    onMove?.(id, to.x, to.y, { coalesce: true })
    setPinned(true)
    setStatus(t('planPreview.verplaatst', { titel: titleOf(id) }))
  }

  const arrange = () => {
    if (readOnly || !onArrange || !hasPositions(plan)) return
    onArrange()
    setPinned(false)
    setStatus(t('planPreview.geschikt'))
    // Het knop wordt disabled zodra er geen posities meer zijn en verliest dan de focus.
    viewportRef.current?.focus({ preventScroll: true })
  }

  /** Terug naar "past in het venster": zoom 1 en een nieuwe schaal. */
  const refit = () => {
    setPinned(false)
    zoomTo(1)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Sneltoetsen met één teken niet afvangen tijdens typen (WCAG 2.1.4): alleen als de viewport zelf of een kaart focus heeft.
    const el = e.target as HTMLElement
    if (el.closest('input, textarea, select, [contenteditable]')) return
    if (e.key === '+' || e.key === '=') zoomTo(zoom * ZOOM_STEP)
    else if (e.key === '-') zoomTo(zoom / ZOOM_STEP)
    else if (e.key === '0') refit()
  }

  const fileBase = bestandsBasis(plan.familyMember.name)
  const pixelRatio = () => {
    // 300 dpi print resolution for the chosen paper size.
    const targetPx = (page.w / 25.4) * 300
    return layout ? targetPx / layout.width : 2
  }

  // Render the sheet without on-screen-only marks (hover/selection highlight).
  const capture = async <T,>(fn: (node: HTMLElement) => Promise<T>): Promise<T | null> => {
    const node = sheetRef.current
    if (!node) return null
    node.classList.add('pv-exporting')
    try {
      return await fn(node)
    } finally {
      node.classList.remove('pv-exporting')
    }
  }
  // fontEmbedCSS: het lettertype zit als data-URL in de export, zodat een SVG offline hetzelfde toont
  // en html-to-image geen stylesheets of lettertypebestanden hoeft op te halen (#14, ADR-0001).
  const exportOptions = () => ({ backgroundColor: '#ffffff', fontEmbedCSS: fontEmbedCSS() })
  const pngOptions = () => ({ ...exportOptions(), pixelRatio: pixelRatio(), style: { transform: 'none' } })

  useImperativeHandle(ref, () => ({
    renderPng: () => capture((node) => toPng(node, pngOptions())),
    exportPng: async () => {
      const url = await capture((node) => toPng(node, pngOptions()))
      if (url) download(url, `${fileBase}.png`)
    },
    exportSvg: async () => {
      const url = await capture((node) => toSvg(node, { ...exportOptions(), style: { transform: 'none' } }))
      if (url) download(url, `${fileBase}.svg`)
    },
    exportPdf: async ({ authors, now = new Date(), onTooSmall }) => {
      if (!layout) return undefined
      const l = layout
      const dossier = { name: plan.familyMember.name, created: now, version: new Date(plan.updatedAt), authors }
      const tr = dossierTransform(page, l.width, l.height, dossier)
      const ops = await capture(async (node) => sheetOps(node, l, tr))
      if (!ops) return undefined
      const smallest = smallestTextSize(ops)
      const tooSmall = smallest !== null && smallest < MIN_READABLE_PT
      if (tooSmall) onTooSmall?.(smallest)
      const { bytes, replaced } = buildDossierPdf(page, ops, dossier)
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
      try {
        download(url, `${fileBase}.pdf`)
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
      return { replaced, tooSmall }
    },
  }))

  const pos = (id: string): React.CSSProperties => {
    const b = id === '__center' ? layout?.center : layout?.boxes[id]
    return b ? { left: b.x, top: b.y } : { left: 0, top: 0, visibility: 'hidden' }
  }

  // Op een smartphone zijn onderdeelkaarten in de verkleinde mindmap te klein als tikdoel (< 44 px).
  // Daar gaan onderdelen via de leesweergave (gelijkwaardige bediening, WCAG 2.5.8); alleen de
  // domeinkaarten blijven aantikbaar.
  const uid = useId()
  const selectFor = (sub: boolean) => (sub && isPhone ? undefined : onSelect)
  const card = (a: LifeAspect, sub: boolean) => {
    const onSelect = selectFor(sub)
    const titleId = `${uid}-titel-${a.id}`
    const menuOpen = menuId === a.id
    const panelId = `${uid}-menu-${a.id}`
    // Op een smartphone zijn de onderdeelkaarten van de verkleinde mindmap te klein voor een eigen doel
    // (2.5.8): net als bij onSelect krijgen ze daar geen bediening; de leesweergave is het alternatief.
    const canMove = canMoveAny && !(sub && isPhone)
    const canEdit = canEditAny && !(sub && isPhone)
    const editing = canEdit && editId === a.id
    const interactive = !!onSelect || canMove || canEdit
    const title = a.title || (sub ? t('preview.onderdeel') : t('domainEditor.domeinFallback'))
    return (
    <div
      key={a.id}
      data-measure={a.id}
      data-card={a.id}
      className={`pv-card ${sub ? 'pv-sub' : ''} ${activeId === a.id ? 'pv-active' : ''} ${drag?.id === a.id ? 'pv-dragging' : ''} ${canDrag && !editing ? 'pv-draggable' : ''} ${editing ? 'pv-editing' : ''}`}
      style={{ ...pos(a.id), width: sub ? SUB_W : CARD_W, '--pv-soft': mixWithWhite(a.color, 0.62), '--pv-accent': a.color } as React.CSSProperties}
      onClick={
        canEdit
          ? (e) => {
              if (editing || suppressClick.current) return
              const target = e.target as HTMLElement
              if (target.closest('.pv-chrome, a')) return
              // Een klik op de sleepgreep (zonder slepen) opent geen bewerkmodus (spec §6.5): ze focust alleen de kaart.
              if (target.closest('.pv-grip')) {
                e.currentTarget.focus()
                return
              }
              openEdit(a.id)
            }
          : onSelect
            ? (e) => !suppressClick.current && !(e.target as HTMLElement).closest('.pv-chrome') && onSelect(a.id)
            : undefined
      }
      onBlur={
        editing
          ? (e) => {
              // Tab uit de kaart sluit de bewerkmodus (spec §6.5). Geen relatedTarget: het venster verliest de focus, niet sluiten.
              const next = e.relatedTarget as Node | null
              if (next && !e.currentTarget.contains(next)) setEditIdState(null)
            }
          : undefined
      }
      onDragStart={canDrag && !editing ? (e) => e.preventDefault() : undefined}
      onPointerDown={canDrag ? (e) => onCardPointerDown(e, a.id) : undefined}
      onPointerMove={canDrag ? onCardPointerMove : undefined}
      onPointerUp={canDrag ? onCardPointerUp : undefined}
      onPointerCancel={canDrag ? () => cancelDragFn() : undefined}
      onFocus={(e) => {
        // Een gefocuste kaart mag niet buiten beeld of onder de rand vallen (WCAG 2.4.11).
        if (e.target === e.currentTarget) e.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }}
      {...(interactive
        ? {
            // Met verplaatsknoppen in de kaart kan ze geen role=button zijn (geneste interactieve elementen).
            // Zonder: de zichtbare inhoud is de naam (WCAG 2.5.3, axe label-content-name-mismatch).
            ...(canMove || canEdit
              ? {
                  role: 'group',
                  'aria-roledescription': t('planPreview.kaart'),
                  'aria-label': title,
                  'aria-describedby': `${uid}-hulp`,
                }
              : { role: 'button' }),
            tabIndex: 0,
            onKeyDown: (e: React.KeyboardEvent) => {
              // Escape in de rich-text-editor sluit alleen die editor (RichText doet dat zelf); de kaart blijft open.
              if (editing && e.key === 'Escape' && !(e.target as HTMLElement).closest('[contenteditable="true"]')) {
                e.preventDefault()
                e.stopPropagation()
                closeEdit(true)
                return
              }
              if (e.target !== e.currentTarget) return
              if (canEdit && e.key === 'Enter') {
                e.preventDefault()
                if (editing) host_().querySelector<HTMLElement>(`[data-card="${a.id}"] .pv-title-input`)?.focus()
                else openEdit(a.id)
                return
              }
              if (canMove && !e.ctrlKey && !e.altKey && !e.metaKey) {
                const delta = arrowDelta(e.key, e.shiftKey)
                if (delta) {
                  // Altijd preventDefault, ook tegen de grens: de pagina scrolt nooit mee (spec §7.1).
                  e.preventDefault()
                  moveBy(a.id, delta)
                  return
                }
              }
              if (onSelect && !canEdit && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                onSelect(a.id)
              }
            },
          }
        : {})}
    >
      <div className={`pv-head ${canMove ? 'pv-head-tools' : ''}`}>
        {canMove && canDrag && (
          <span className="pv-grip" aria-hidden="true">
            <GripIcon />
          </span>
        )}
        {editing ? (
          <input
            className="pv-title-input"
            id={titleId}
            type="text"
            autoComplete="off"
            aria-label={t('planPreview.titelVeld')}
            placeholder={sub ? t('domainEditor.naamVanOnderdeel') : t('domainEditor.naamVanDomein')}
            value={a.title}
            onChange={(e) => {
              const v = e.target.value
              onEdit?.((d) => {
                const f = findAspect(d, a.id)
                if (f) f.aspect.title = v
              }, `title-${a.id}`)
            }}
          />
        ) : (
          <div className="pv-title" id={titleId}>{title}</div>
        )}
        {canMove && (
          <div
            className="pv-chrome"
            onBlur={(e) => {
              if (menuOpen && !e.currentTarget.contains(e.relatedTarget as Node | null)) setMenuId(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && menuOpen) {
                e.preventDefault()
                e.stopPropagation()
                setMenuId(null)
                e.currentTarget.querySelector<HTMLElement>('.pv-menubtn')?.focus()
              }
            }}
          >
            <Button
              variant="bare"
              className="pv-btn pv-menubtn"
              aria-expanded={menuOpen}
              aria-controls={panelId}
              aria-label={t('planPreview.menuKnop', { titel: title })}
              onClick={() => setMenuId(menuOpen ? null : a.id)}
            >
              <FiMove aria-hidden />
            </Button>
            <div id={panelId} className="pv-menu" hidden={!menuOpen}>
              {(
                [
                  ['planPreview.verplaatsLinks', FiArrowLeft, -1, 0],
                  ['planPreview.verplaatsRechts', FiArrowRight, 1, 0],
                  ['planPreview.verplaatsOmhoog', FiArrowUp, 0, -1],
                  ['planPreview.verplaatsOmlaag', FiArrowDown, 0, 1],
                ] as const
              ).map(([key, Icon, dx, dy]) => (
                <Button key={key} variant="bare" className="pv-btn" aria-label={t(key)} onClick={() => moveBy(a.id, { x: dx * STEP, y: dy * STEP })}>
                  <Icon aria-hidden />
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
      {groupRows(a.details).map((row) => (
        <div className="pv-row" key={row[0].id}>
          {row.map((d) => (
            <div className="pv-point" key={d.id}>
              {editing ? (
                <RichText
                  value={d.content}
                  placeholder={t('domainEditor.typHierEnterVoorEen')}
                  onChange={(html) =>
                    onEdit?.((dr) => {
                      const x = findAspect(dr, a.id)?.aspect.details.find((y) => y.id === d.id)
                      if (x) x.content = html
                    }, `point-${d.id}`)
                  }
                />
              ) : (
                <SafeHtml html={d.content} />
              )}
              {d.sections && d.sections.length > 0 && (
                <div className="pv-cols">
                  {d.sections.map((s) => (
                    <div key={s.id}>
                      {editing ? (
                        <input
                          className="pv-col-input"
                          type="text"
                          autoComplete="off"
                          aria-label={t('planPreview.kolomTitelVeld')}
                          value={s.title}
                          onChange={(e) => {
                            const v = e.target.value
                            onEdit?.((dr) => {
                              const x = findAspect(dr, a.id)?.aspect.details.find((y) => y.id === d.id)?.sections?.find((y) => y.id === s.id)
                              if (x) x.title = v
                            }, `col-${s.id}`)
                          }}
                        />
                      ) : (
                        <div className="pv-col-title">{s.title}</div>
                      )}
                      {editing ? (
                        <RichText
                          value={s.content}
                          placeholder={t('domainEditor.inhoud')}
                          onChange={(html) =>
                            onEdit?.((dr) => {
                              const x = findAspect(dr, a.id)?.aspect.details.find((y) => y.id === d.id)?.sections?.find((y) => y.id === s.id)
                              if (x) x.content = html
                            }, `colc-${s.id}`)
                          }
                        />
                      ) : (
                        <SafeHtml html={s.content} />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
      {editing && (
        <div className="pv-done">
          <Button onClick={() => closeEdit(true)}>{t('planPreview.klaar')}</Button>
        </div>
      )}
    </div>
  )
  }

  const name = plan.familyMember.name || t('preview.naam')

  return (
    <div className="pv-frame">
    {/* De werkbalk van het werkvlak (spec mindmap-bewerken §7.1): bovenaan, vóór de kaarten in de tabvolgorde.
        De zoomknoppen staan hier en niet meer over het werkvlak, zodat ze nooit een kaart of de bladrand bedekken. */}
    <div className="pv-werkbalk">
      {canMoveAny && onArrange && (
        <div className="pv-bar">
          <Button onClick={arrange} disabled={!hasPositions(plan)}>
            {t('planPreview.schik')}
          </Button>
        </div>
      )}
      <div className="topbar-fill" />
      <div className="pv-zoom" role="group" aria-label={t('planPreview.zoom')}>
        <Button variant="icon" aria-label={t('planPreview.uitzoomen')} title={t('planPreview.uitzoomen')} aria-disabled={zoom <= 1} onClick={() => zoom > 1 && zoomTo(zoom / ZOOM_STEP)}>
          <FiZoomOut aria-hidden />
        </Button>
        <Button variant="icon" aria-label={t('planPreview.pasInVenster')} title={t('planPreview.pasInVenster')} aria-disabled={zoom === 1 && !pinned} onClick={() => (zoom !== 1 || pinned) && refit()}>
          <FiMinimize aria-hidden />
        </Button>
        <Button variant="icon" aria-label={t('planPreview.inzoomen')} title={t('planPreview.inzoomen')} aria-disabled={zoom >= ZOOM_MAX} onClick={() => zoom < ZOOM_MAX && zoomTo(zoom * ZOOM_STEP)}>
          <FiZoomIn aria-hidden />
        </Button>
      </div>
    </div>
    {canMoveAny && <p id={`${uid}-hulp`} className="sr-only">{t('planPreview.toetsenHulp')}</p>}
    <div className="pv-stage">
    <div
      className={`pv-viewport ${canMoveAny ? 'pv-werkvlak' : ''}`}
      ref={viewportRef}
      role="group"
      aria-label={t('planPreview.mindmap')}
      aria-keyshortcuts="+ - 0"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDownCapture={(e) => {
        // Een tweede vinger tijdens het slepen: het slepen breekt af en de pinch-zoom neemt over (spec §8.2).
        if (dragRef.current && e.pointerId !== dragRef.current.pointerId) cancelDragFn()
      }}
    >
      <div className="pv-scaler" ref={scalerRef} style={{ width: (layout?.width ?? 0) * scale * zoom, height: (layout?.height ?? 0) * scale * zoom }}>
        <div
          ref={sheetRef}
          className="pv-sheet"
          style={{ width: layout?.width, height: layout?.height, transform: `scale(${scale * zoom})`, '--pv-inv': 1 / (scale * zoom) } as React.CSSProperties}
        >
          {canMoveAny && (
            <span className="pv-edge" data-pv-edge>
              <span className="pv-edge-label">{t('planPreview.bladRand', { formaat: pageSize })}</span>
            </span>
          )}
          {layout && (
            <svg className="pv-links" width={layout.width} height={layout.height} aria-hidden="true">
              <defs>
                <marker id="pv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0 0 L10 5 L0 10 z" fill={INK} />
                </marker>
              </defs>
              {layout.links.map((l) => {
                const from = l.from === '__center' ? layout.center : layout.boxes[l.from]
                const to = layout.boxes[l.to]
                if (!from || !to) return null
                return (
                  <path
                    key={l.to}
                    d={linkPath(l, from, to)}
                    fill="none"
                    stroke={INK}
                    strokeWidth={l.sub ? 2 : 3}
                    strokeLinejoin="round"
                    opacity={l.sub ? 0.75 : 1}
                    markerEnd="url(#pv-arrow)"
                  />
                )
              })}
            </svg>
          )}
          <div className="pv-center" data-measure="__center" style={pos('__center')}>
            {isSafeImageDataUrl(plan.familyMember.photo) && <img src={plan.familyMember.photo} alt="" className="pv-photo" />}
            <div className="pv-name" style={{ color: NAME_COLOR }}>{name}</div>
          </div>
          {plan.aspects.length === 0 && <div className="pv-empty">{t('planPreview.hetPlanVerschijntHierZodra')}</div>}
          {plan.aspects.map((a) => [card(a, false), ...(a.subAspects ?? []).map((s) => card(s, true))])}
        </div>
      </div>
    </div>
    </div>
    <p className="pv-status" role="status" aria-live="polite">{status}</p>
    </div>
  )
})

import { Button } from '@binnenzak/ui'
import { t, useLocale } from '../i18n'
import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FiMinimize, FiZoomIn, FiZoomOut } from 'react-icons/fi'
import { toPng, toSvg } from 'html-to-image'
import { fontEmbedCSS } from '@binnenzak/ui'
import type { Detail, FamilyPlan, LifeAspect, PageOrientation, PageSize } from '../types'
import { localizeQrAlts } from '../types/planDSL'
import { isSafeImageDataUrl, sanitizeHtml } from '../sanitize'
import { pageSizeMm } from '../model'
import { useIsPhone } from '../useIsPhone'
import { ZOOM_MAX, ZOOM_STEP, clampZoom, focusFraction, pinchZoom, scrollForFocus, touchDistance } from '../zoom'

/*
 * The printable plan. Cards are real HTML so their size is measured, not guessed;
 * a two-sided mind-map layout then places them without overlap:
 * domains alternate right/left of the name (clockwise), sub-parts sit further out.
 */

const CARD_W = 300
const SUB_INDENT = 34 // sub-parts hang under their domain, indented outward
const SUB_W = CARD_W - SUB_INDENT
const GAP_Y = 30
const SUB_GAP_Y = 12
const CENTER_GAP_X = 110
const MARGIN = 40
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

type Box = { x: number; y: number; w: number; h: number }
interface Link {
  from: string
  to: string
  sub: boolean
  /** Which side of the name the domain is on. */
  dir: 1 | -1
}
interface Layout {
  boxes: Record<string, Box>
  center: Box
  width: number
  height: number
  links: Link[]
}

function computeLayout(plan: FamilyPlan, size: Record<string, { w: number; h: number }>, ratio: number): Layout | null {
  const centerSize = size.__center
  if (!centerSize) return null

  // A block = a domain card with its sub-parts stacked underneath.
  const blocks = plan.aspects.map((a) => {
    const own = size[a.id] ?? { w: CARD_W, h: 80 }
    const subs = (a.subAspects ?? []).map((s) => ({ s, ...(size[s.id] ?? { w: SUB_W, h: 60 }) }))
    const h = own.h + subs.reduce((t, s) => t + SUB_GAP_Y + s.h, 0)
    return { a, own, subs, h }
  })

  // Split the list in reading order (right side top→bottom, then left side bottom→top)
  // at the point where both sides are closest in height.
  const stackH = (list: typeof blocks) => list.reduce((t, b) => t + b.h, 0) + Math.max(0, list.length - 1) * GAP_Y
  let split = Math.ceil(blocks.length / 2)
  let best = Infinity
  for (let k = 1; k <= blocks.length; k++) {
    const worst = Math.max(stackH(blocks.slice(0, k)), stackH(blocks.slice(k)))
    if (worst < best - 0.5) {
      best = worst
      split = k
    }
  }
  const right = blocks.slice(0, split)
  const left = blocks.slice(split).reverse()

  const boxes: Record<string, Box> = {}
  const links: Link[] = []

  const placeSide = (list: typeof blocks, dir: 1 | -1) => {
    let y = -stackH(list) / 2
    const cardX = dir === 1 ? centerSize.w / 2 + CENTER_GAP_X : -(centerSize.w / 2 + CENTER_GAP_X) - CARD_W
    list.forEach((b) => {
      boxes[b.a.id] = { x: cardX, y, w: b.own.w, h: b.own.h }
      links.push({ from: '__center', to: b.a.id, sub: false, dir })
      let sy = y + b.own.h
      b.subs.forEach((s) => {
        sy += SUB_GAP_Y
        const sx = dir === 1 ? cardX + SUB_INDENT : cardX
        boxes[s.s.id] = { x: sx, y: sy, w: s.w, h: s.h }
        links.push({ from: b.a.id, to: s.s.id, sub: true, dir })
        sy += s.h
      })
      y += b.h + GAP_Y
    })
  }
  placeSide(right, 1)
  placeSide(left, -1)

  const center: Box = { x: -centerSize.w / 2, y: -centerSize.h / 2, w: centerSize.w, h: centerSize.h }
  const all = [center, ...Object.values(boxes)]
  let minX = Math.min(...all.map((b) => b.x)) - MARGIN
  let maxX = Math.max(...all.map((b) => b.x + b.w)) + MARGIN
  let minY = Math.min(...all.map((b) => b.y)) - MARGIN
  let maxY = Math.max(...all.map((b) => b.y + b.h)) + MARGIN
  // A small plan should not be blown up: keep a minimum sheet width.
  const MIN_W = 1000
  if (maxX - minX < MIN_W) {
    const extra = MIN_W - (maxX - minX)
    minX -= extra / 2
    maxX += extra / 2
  }
  // Grow the sheet to the paper's proportions so what you see is what prints.
  const w = maxX - minX
  const h = maxY - minY
  if (w / h < ratio) {
    const extra = h * ratio - w
    minX -= extra / 2
    maxX += extra / 2
  } else {
    const extra = w / ratio - h
    minY -= extra / 2
    maxY += extra / 2
  }
  const shift = (b: Box): Box => ({ ...b, x: b.x - minX, y: b.y - minY })
  Object.keys(boxes).forEach((k) => (boxes[k] = shift(boxes[k])))
  return { boxes, center: shift(center), width: maxX - minX, height: maxY - minY, links }
}

/** SVG path for a connector: a curve from the name to a domain, an elbow from a domain to its sub-part. */
const linkPath = (l: Link, from: Box, to: Box) => {
  if (l.sub) {
    const x = l.dir === 1 ? to.x - SUB_INDENT / 2 : to.x + to.w + SUB_INDENT / 2
    const y = to.y + Math.min(22, to.h / 2)
    const x2 = l.dir === 1 ? to.x : to.x + to.w
    return `M${x} ${from.y + from.h} V${y} H${x2}`
  }
  const x1 = l.dir === 1 ? from.x + from.w : from.x
  const x2 = l.dir === 1 ? to.x : to.x + to.w
  const y1 = from.y + from.h / 2
  const y2 = to.y + Math.min(to.h / 2, 40)
  const mx = (x1 + x2) / 2
  return `M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
}

export interface PlanPreviewHandle {
  exportPng: () => Promise<void>
  exportSvg: () => Promise<void>
  /** PNG data-url at print resolution, used for printing. */
  renderPng: () => Promise<string | null>
}

const download = (href: string, name: string) => {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export const PlanPreview = forwardRef<
  PlanPreviewHandle,
  { plan: FamilyPlan; pageSize: PageSize; orientation: PageOrientation; onSelect?: (aspectId: string) => void; activeId?: string | null; fit?: 'width' | 'contain' }
>(({ plan, pageSize, orientation, onSelect, activeId, fit = 'contain' }, ref) => {
  const isPhone = useIsPhone()
  const sheetRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const scalerRef = useRef<HTMLDivElement>(null)
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({})
  const [scale, setScale] = useState(1)
  // Extra zoom bovenop "past in het venster" (1). Boven 1 scrolt het venster, en slepen met een
  // vinger is dan gewoon scrollen (B-06, #16).
  const [zoom, setZoom] = useState(1)
  const focus = useRef<{ fx: number; fy: number; ox: number; oy: number } | null>(null)
  const page = pageSizeMm(pageSize, orientation)
  const layout = computeLayout(plan, sizes, page.w / page.h)

  // Measure every card after each render; re-layout only when a size really changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally runs after every render
  useLayoutEffect(() => {
    const el = sheetRef.current
    if (!el) return
    const next: Record<string, { w: number; h: number }> = {}
    el.querySelectorAll<HTMLElement>('[data-measure]').forEach((node) => {
      next[node.dataset.measure!] = { w: node.offsetWidth, h: node.offsetHeight }
    })
    const changed =
      Object.keys(next).length !== Object.keys(sizes).length ||
      Object.entries(next).some(([k, v]) => !sizes[k] || Math.abs(sizes[k].w - v.w) > 0.5 || Math.abs(sizes[k].h - v.h) > 0.5)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- meten na het renderen kan niet anders; alleen bij echte verandering
    if (changed) setSizes(next)
  })

  // Scale the sheet to fit the available space.
  useLayoutEffect(() => {
    const vp = viewportRef.current
    if (!vp || !layout) return
    const fitNow = () => {
      const sx = (vp.clientWidth - 32) / layout.width
      const sy = (vp.clientHeight - 32) / layout.height
      setScale(Math.max(0.1, fit === 'width' ? sx : Math.min(sx, sy)))
    }
    fitNow()
    const ro = new ResizeObserver(fitNow)
    ro.observe(vp)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the sheet size matters
  }, [layout?.width, layout?.height, fit])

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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') zoomTo(zoom * ZOOM_STEP)
    else if (e.key === '-') zoomTo(zoom / ZOOM_STEP)
    else if (e.key === '0') zoomTo(1)
  }

  const fileBase = `${(plan.familyMember.name || 'plan').trim().replace(/[^\p{L}\p{N}_-]+/gu, '-')}-gezinsplan`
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
    return (
    <div
      key={a.id}
      data-measure={a.id}
      className={`pv-card ${sub ? 'pv-sub' : ''} ${activeId === a.id ? 'pv-active' : ''}`}
      style={{ ...pos(a.id), width: sub ? SUB_W : CARD_W, background: mixWithWhite(a.color, 0.62) }}
      onClick={onSelect ? () => onSelect(a.id) : undefined}
      {...(onSelect
        ? {
            role: 'button',
            // Geen aria-label(ledby): de naam is de zichtbare inhoud van de kaart (WCAG 2.5.3,
            // axe label-content-name-mismatch), zodat schermlezers ook de details horen.
            tabIndex: 0,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(a.id)
              }
            },
          }
        : {})}
    >
      <div className="pv-title" id={titleId}>{a.title || (sub ? t('preview.onderdeel') : t('domainEditor.domeinFallback'))}</div>
      {groupRows(a.details).map((row) => (
        <div className="pv-row" key={row[0].id}>
          {row.map((d) => (
            <div className="pv-point" key={d.id}>
              <SafeHtml html={d.content} />
              {d.sections && d.sections.length > 0 && (
                <div className="pv-cols">
                  {d.sections.map((s) => (
                    <div key={s.id}>
                      <div className="pv-col-title">{s.title}</div>
                      <SafeHtml html={s.content} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
  }

  const name = plan.familyMember.name || t('preview.naam')

  return (
    <div className="pv-frame">
    <div
      className="pv-viewport"
      ref={viewportRef}
      role="group"
      aria-label={t('planPreview.mindmap')}
      aria-keyshortcuts="+ - 0"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className="pv-scaler" ref={scalerRef} style={{ width: (layout?.width ?? 0) * scale * zoom, height: (layout?.height ?? 0) * scale * zoom }}>
        <div
          ref={sheetRef}
          className="pv-sheet"
          style={{ width: layout?.width, height: layout?.height, transform: `scale(${scale * zoom})` }}
        >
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
    <div className="pv-zoom">
      <Button variant="icon" aria-label={t('planPreview.uitzoomen')} title={t('planPreview.uitzoomen')} aria-disabled={zoom <= 1} onClick={() => zoom > 1 && zoomTo(zoom / ZOOM_STEP)}>
        <FiZoomOut aria-hidden />
      </Button>
      <Button variant="icon" aria-label={t('planPreview.pasInVenster')} title={t('planPreview.pasInVenster')} aria-disabled={zoom === 1} onClick={() => zoom !== 1 && zoomTo(1)}>
        <FiMinimize aria-hidden />
      </Button>
      <Button variant="icon" aria-label={t('planPreview.inzoomen')} title={t('planPreview.inzoomen')} aria-disabled={zoom >= ZOOM_MAX} onClick={() => zoom < ZOOM_MAX && zoomTo(zoom * ZOOM_STEP)}>
        <FiZoomIn aria-hidden />
      </Button>
    </div>
    </div>
  )
})

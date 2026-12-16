/*
 * Weergavemodel (#157, docs/specs/weergaven.md): leidt uit het plan één gedeeld model af
 * waarop Boom, Tabel, Kaarten en Levenswiel steunen.
 *
 * Puur: de invoer wordt niet gewijzigd, er is geen globale toestand, geen netwerk en geen log
 * (ADR-0001). HTML wordt eerst gesaneerd en daarna alleen gelezen in een inert document
 * (DOMParser): een <img onerror> laadt of voert dus nooit iets uit tijdens de afleiding.
 */
import { isEmptyHtml } from '../model'
import { isSafeImageDataUrl, sanitizeHtml } from '../sanitize'
import type { FamilyPlan, LifeAspect } from '../types'

/** Een blok: een tekstblok of een kolom van een tekstblok (spec §2). */
export interface ViewBlock {
  id: string
  source: 'detail' | 'section'
  label: string | null
  key: string | null
  html: string
}

export interface ViewGoal {
  html: string
  text: string
}

export interface ViewNode {
  id: string
  title: string
  color: string
  depth: 0 | 1
  blocks: ViewBlock[]
  goal: ViewGoal | null
  children: ViewNode[]
}

export interface ViewModel {
  person: { name: string; photo: string | null }
  nodes: ViewNode[]
}

export interface TableColumn {
  key: string
  label: string
}

export interface TableRow {
  node: ViewNode
  parentId: string | null
  cells: ViewBlock[][]
  other: ViewBlock[]
}

export interface TableModel {
  columns: TableColumn[]
  hasOther: boolean
  rows: TableRow[]
}

/** Woorden in de inhoud van het plan (geen UI-tekst) die 'doel' betekenen (spec §5.1). */
export const GOAL_KEYS: readonly string[] = ['doel', 'doelen']

/** Een label is hoogstens zoveel tekens lang (spec §2.1). */
export const MAX_LABEL_LENGTH = 60

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim()
const stripColon = (s: string): string => s.replace(/\s*:$/, '')

/** Sleutel van een label (spec §2.3). */
export function labelKey(label: string): string {
  return stripColon(collapse(label.normalize('NFC'))).toLowerCase()
}

/** Weergave van een label: platte tekst, witruimte samengevouwen, zonder afsluitende ':'. */
const displayLabel = (raw: string): string => stripColon(collapse(raw))

const parse = (html: string): HTMLElement => new DOMParser().parseFromString(html, 'text/html').body

const isMeaningless = (n: Node): boolean =>
  n.nodeType === Node.COMMENT_NODE || (n.nodeType === Node.TEXT_NODE && !(n.textContent ?? '').trim())

const firstMeaningful = (parent: Node): Node | null => {
  for (const n of Array.from(parent.childNodes)) if (!isMeaningless(n)) return n
  return null
}

const isBold = (n: Node | null): n is HTMLElement =>
  n !== null && n.nodeType === Node.ELEMENT_NODE && ['STRONG', 'B'].includes((n as Element).tagName)

const noLabel = (html: string) => ({ label: null, key: null, html })

/** Haalt het label uit een tekstblok (spec §2.1 en §2.2). Saneert zelf eerst. */
export function blockLabel(html: string): { label: string | null; key: string | null; html: string } {
  const clean = sanitizeHtml(html)
  const body = parse(clean)

  let container: Node = body
  let first = firstMeaningful(body)
  if (first && first.nodeType === Node.ELEMENT_NODE && (first as Element).tagName === 'P') {
    container = first
    first = firstMeaningful(first)
  }
  if (!isBold(first)) return noLabel(clean)

  // Wat volgt het vette stuk? Vorm 2: een tekstknooppunt dat met ':' begint.
  const next = first.nextSibling
  const colonAfter = next !== null && next.nodeType === Node.TEXT_NODE && /^\s*:/.test(next.textContent ?? '')
  const raw = collapse(first.textContent ?? '')
  if (!raw.endsWith(':') && !colonAfter) return noLabel(clean)

  const label = displayLabel(raw)
  if (!label || label.length > MAX_LABEL_LENGTH) return noLabel(clean)

  if (colonAfter && next) next.textContent = (next.textContent ?? '').replace(/^\s*:/, '')
  first.remove()
  // Witruimte aan het begin van de rest weg.
  const lead = firstMeaningful(container)
  const firstNode = container.firstChild
  if (firstNode && firstNode.nodeType === Node.TEXT_NODE) {
    firstNode.textContent = (firstNode.textContent ?? '').replace(/^\s+/, '')
  } else if (lead && lead.nodeType === Node.TEXT_NODE) {
    lead.textContent = (lead.textContent ?? '').replace(/^\s+/, '')
  }
  if (container !== body && container instanceof Element) {
    const empty = !(container.textContent ?? '').trim() && !container.querySelector('img,table')
    if (empty) container.remove()
  }
  return { label, key: labelKey(label), html: body.innerHTML.trim() }
}

function sectionBlock(s: { id: string; title: string; content: string }): ViewBlock | null {
  const content = sanitizeHtml(s.content)
  const title = displayLabel(s.title)
  const label = title && title.length <= MAX_LABEL_LENGTH ? title : null
  if (!label && isEmptyHtml(content)) return null
  return { id: s.id, source: 'section', label, key: label === null ? null : labelKey(label), html: content }
}

function blocksOf(aspect: LifeAspect): ViewBlock[] {
  const out: ViewBlock[] = []
  for (const d of aspect.details ?? []) {
    const clean = sanitizeHtml(d.content)
    if (!isEmptyHtml(clean)) {
      const b = blockLabel(clean)
      out.push({ id: d.id, source: 'detail', ...b })
    }
    for (const s of d.sections ?? []) {
      const sb = sectionBlock(s)
      if (sb) out.push(sb)
    }
  }
  return out
}

function goalOf(blocks: ViewBlock[]): ViewGoal | null {
  const b = blocks.find((x) => x.key !== null && GOAL_KEYS.includes(x.key))
  if (!b || isEmptyHtml(b.html)) return null
  const body = parse(b.html)
  body.querySelectorAll('img,table').forEach((e) => e.remove())
  const text = collapse(body.textContent ?? '')
  // Spec §5.1: is de rest van het doelblok leeg (bv. alleen een afbeelding of tabel), dan geen doel.
  if (!text) return null
  return { html: b.html, text }
}

function nodeOf(aspect: LifeAspect, depth: 0 | 1): ViewNode {
  const blocks = blocksOf(aspect)
  return {
    id: aspect.id,
    title: aspect.title,
    color: aspect.color,
    depth,
    blocks,
    goal: goalOf(blocks),
    children: depth === 0 ? (aspect.subAspects ?? []).map((a) => nodeOf(a, 1)) : [],
  }
}

/** Leidt het gedeelde weergavemodel af uit het plan (spec §3). Wijzigt het plan niet. */
export function deriveViewModel(plan: FamilyPlan): ViewModel {
  const photo = plan.familyMember.photo
  return {
    person: {
      name: (plan.familyMember.name ?? '').trim(),
      photo: isSafeImageDataUrl(photo) ? photo : null,
    },
    nodes: (plan.aspects ?? []).map((a) => nodeOf(a, 0)),
  }
}

/** Leidt de tabel af (spec §4): één kolom per sleutel, in volgorde van eerste voorkomen. */
export function deriveTable(model: ViewModel): TableModel {
  const index = new Map<string, number>()
  const columns: TableColumn[] = []
  const flat: { node: ViewNode; parentId: string | null }[] = []
  for (const n of model.nodes) {
    flat.push({ node: n, parentId: null })
    for (const c of n.children) flat.push({ node: c, parentId: n.id })
  }
  // Eén doorgang: kolommen bepalen, per rij de blokken per kolomindex bewaren.
  const perRow = flat.map(({ node }) => {
    const byCol = new Map<number, ViewBlock[]>()
    const other: ViewBlock[] = []
    for (const b of node.blocks) {
      if (b.key === null || b.label === null) {
        other.push(b)
        continue
      }
      let i = index.get(b.key)
      if (i === undefined) {
        i = columns.length
        index.set(b.key, i)
        columns.push({ key: b.key, label: b.label })
      }
      const list = byCol.get(i)
      if (list) list.push(b)
      else byCol.set(i, [b])
    }
    return { byCol, other }
  })
  const rows: TableRow[] = flat.map(({ node, parentId }, r) => {
    const { byCol, other } = perRow[r]
    const cells: ViewBlock[][] = new Array(columns.length)
    for (let i = 0; i < columns.length; i++) cells[i] = byCol.get(i) ?? []
    return { node, parentId, cells, other }
  })
  return { columns, hasOther: rows.some((r) => r.other.length > 0), rows }
}

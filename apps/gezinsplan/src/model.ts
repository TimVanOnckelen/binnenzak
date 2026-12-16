import { t } from './i18n'
import qrcode from 'qrcode-generator'
import type { FamilyPlan, LifeAspect, Detail, DetailSection, PageOrientation, PageSize } from './types'
import { COLORS } from './constants'
import { isSafeImageDataUrl, sanitizeHtml, sanitizeHtmlReport } from './sanitize'
import { dataUrlToSafeImageDataUrl, type ImageCodec } from './imageUpload'
import { normalizePosition } from './positions'
import { isViewKey } from './views/registry'

/**
 * Nieuwe id: altijd een UUID uit WebCrypto. Het bestandsformaat eist UUID's voor elk onderdeel
 * (ADR-0003 punt 3); de oude terugval op Date.now() en Math.random() gaf geen UUID en was
 * voorspelbaar. crypto.randomUUID bestaat in elke browser die de app ondersteunt (https).
 */
export const newId = (): string => crypto.randomUUID()

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export const stripHtml = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

export const isEmptyHtml = (html: string): boolean =>
  !stripHtml(html) && !/<(img|table)\b/i.test(html)

export function qrImage(text: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const src = qr.createDataURL(6, 4)
  // Escape the text: it ends up inside an attribute of HTML that is rendered as markup.
  const alt = t('richText.qrAlt', { tekst: text }).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<img src="${src}" alt="${alt}" />`
}

export function emptyPlan(): FamilyPlan {
  return {
    id: newId(),
    familyMember: { id: newId(), name: '' },
    aspects: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

export function newAspect(title: string, color: string, details: string[] = []): LifeAspect {
  return {
    id: newId(),
    title,
    color,
    details: details.map((content) => ({ id: newId(), content })),
  }
}

export function newDetail(content = ''): Detail {
  return { id: newId(), content }
}

export function newSection(): DetailSection {
  return { id: newId(), title: t('model.nieuweKolom'), content: '' }
}

/** Standard life domains offered when starting a plan. */
export const STANDARD_DOMAINS = [
  t('model.standaardDomein.1'),
  t('model.standaardDomein.2'),
  t('model.standaardDomein.3'),
  t('model.standaardDomein.4'),
  t('model.standaardDomein.5'),
  t('model.standaardDomein.6'),
  t('model.standaardDomein.7'),
  t('model.standaardDomein.8'),
]

export const nextColor = (plan: FamilyPlan): string => {
  const used = new Set(plan.aspects.map((a) => a.color.toLowerCase()))
  return COLORS.find((c) => !used.has(c.toLowerCase())) ?? COLORS[plan.aspects.length % COLORS.length]
}

/** Guiding questions for the step-by-step mode. */
export const GENERAL_QUESTIONS = [
  t('model.algemeneVraag.1'),
  t('model.algemeneVraag.2'),
  t('model.algemeneVraag.3'),
  t('model.algemeneVraag.4'),
  t('model.algemeneVraag.5'),
  t('model.algemeneVraag.6'),
]

const DOMAIN_QUESTIONS: { match: RegExp; questions: string[] }[] = [
  { match: /school|werk|studie|opleiding/i, questions: [t('model.domeinVragen1.1'), t('model.domeinVragen1.2'), t('model.domeinVragen1.3'), t('model.domeinVragen1.4'), t('model.domeinVragen1.5')] },
  { match: /gezin|familie|vriend/i, questions: [t('model.domeinVragen2.1'), t('model.domeinVragen2.2'), t('model.domeinVragen2.3'), t('model.domeinVragen2.4')] },
  { match: /gezond|welzijn|zorg/i, questions: [t('model.domeinVragen3.1'), t('model.domeinVragen3.2'), t('model.domeinVragen3.3'), t('model.domeinVragen3.4')] },
  { match: /hobby|vrije tijd|sport/i, questions: [t('model.domeinVragen4.1'), t('model.domeinVragen4.2'), t('model.domeinVragen4.3')] },
  { match: /toekomst|doel/i, questions: [t('model.domeinVragen5.1'), t('model.domeinVragen5.2'), t('model.domeinVragen5.3')] },
  { match: /wonen|huis/i, questions: [t('model.domeinVragen6.1'), t('model.domeinVragen6.2')] },
  { match: /financ|geld/i, questions: [t('model.domeinVragen7.1'), t('model.domeinVragen7.2'), t('model.domeinVragen7.3')] },
  { match: /netwerk|hulpverlen/i, questions: [t('model.domeinVragen8.1'), t('model.domeinVragen8.2'), t('model.domeinVragen8.3')] },
]

export const questionsFor = (title: string): string[] => {
  const specific = DOMAIN_QUESTIONS.filter((d) => d.match.test(title)).flatMap((d) => d.questions)
  return [...specific, ...GENERAL_QUESTIONS]
}

/** Finds a (sub-)aspect by id anywhere in the plan. Works on drafts. */
export function findAspect(
  plan: FamilyPlan,
  id: string,
): { aspect: LifeAspect; list: LifeAspect[]; parent?: LifeAspect } | undefined {
  for (const aspect of plan.aspects) {
    if (aspect.id === id) return { aspect, list: plan.aspects }
    const sub = aspect.subAspects?.find((s) => s.id === id)
    if (sub) return { aspect: sub, list: aspect.subAspects!, parent: aspect }
  }
  return undefined
}

export function findDetail(plan: FamilyPlan, detailId: string): { detail: Detail; aspect: LifeAspect } | undefined {
  const all = plan.aspects.flatMap((a) => [a, ...(a.subAspects ?? [])])
  for (const aspect of all) {
    const detail = aspect.details.find((d) => d.id === detailId)
    if (detail) return { detail, aspect }
  }
  return undefined
}

export const moveItem = <T,>(list: T[], index: number, delta: number) => {
  const target = index + delta
  if (target < 0 || target >= list.length) return
  const [item] = list.splice(index, 1)
  list.splice(target, 0, item)
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i
const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export interface NormalizeReport {
  plan: FamilyPlan
  /** Images dropped because they were not embedded data-URLs (content and photo), see #4. */
  removedImages: number
}

/**
 * Normalizes plans from localStorage/.gpl/.binnenzak files (old string details, missing ids, dates).
 * Input is untrusted (a file can be crafted), so every field that ends up as
 * markup, URL or CSS is validated here. Rendering sanitizes again (defence in depth).
 * Also reports how many images were removed, so the UI can tell the user instead of
 * dropping them silently (#4).
 *
 * Unknown fields are kept on every object (spread), because the file format must write them
 * back unchanged (ADR-0003 punt 5). Spread is safe for a `__proto__` key from JSON.parse: it
 * copies own data properties and never touches the prototype (spec §8.4).
 * Every id becomes a UUID that is unique in the plan (ADR-0003 punt 3), so the plan can always
 * be written as a valid .binnenzak file.
 */
export function normalizePlanReport(raw: FamilyPlan): NormalizeReport {
  let removedImages = 0
  const clean = (html: unknown) => {
    const r = sanitizeHtmlReport(html)
    removedImages += r.removedImages
    return r.html
  }
  // Older versions reused ids like "detail-1"; make every id a unique UUID so editing targets one item.
  const seen = new Set<string>()
  const unique = (id: unknown) => {
    const next = isUuid(id) && !seen.has(id) ? id : newId()
    seen.add(next)
    return next
  }
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const fixDetails = (details: unknown[]): Detail[] =>
    details.flatMap((d): Detail[] => {
      if (typeof d === 'string') return [{ id: unique(undefined), content: clean(d) }]
      if (!isRecord(d)) return []
      return [
        {
          ...d,
          id: unique(d.id),
          content: clean(d.content),
          // Known fields with a wrong type are dropped, so the plan stays valid against the schema.
          startNewRow: typeof d.startNewRow === 'boolean' ? d.startNewRow : undefined,
          sections: d.sections
            ? asArray<unknown>(d.sections)
                .filter(isRecord)
                .map((s) => ({ ...s, id: unique(s.id), title: text(s.title), content: clean(s.content) }))
            : undefined,
        },
      ]
    })
  const fixAspect = (a: Record<string, unknown>): LifeAspect => {
    // Same rules as the file reader (spec mindmap-bewerken.md §2.3): a position that was made in
    // memory (dragging, a store action) is always written as a valid pair, or not at all. The
    // values end up as `left`/`top` of a card, so they must be bounded numbers.
    const position = normalizePosition(a.x, a.y)
    return {
      ...a,
      id: unique(a.id),
      title: text(a.title),
      // The colour goes into inline styles; anything but a hex code could be CSS like url(...)
      // that makes the browser contact an external host.
      color: typeof a.color === 'string' && HEX_COLOR.test(a.color) ? a.color : COLORS[0],
      x: position?.x,
      y: position?.y,
      width: finite(a.width),
      height: finite(a.height),
      details: fixDetails(asArray(a.details)),
      subAspects: a.subAspects ? asArray<unknown>(a.subAspects).filter(isRecord).map(fixAspect) : undefined,
    }
  }
  const member: Record<string, unknown> = isRecord(raw.familyMember) ? raw.familyMember : {}
  // The photo is used as <img src>; an external URL would leak that the plan is opened.
  const photo = isSafeImageDataUrl(member.photo) ? member.photo : undefined
  if (!photo && member.photo) removedImages++
  const plan: FamilyPlan = {
    ...raw,
    id: isUuid(raw.id) ? raw.id : newId(),
    familyMember: { ...member, id: unique(member.id), name: text(member.name), photo },
    aspects: asArray<unknown>(raw.aspects).filter(isRecord).map(fixAspect),
    createdAt: validDate(raw.createdAt),
    updatedAt: validDate(raw.updatedAt),
  }
  // De weergave (#158): alleen een sleutel uit de allowlist. Waarom de sleutel wissen in plaats
  // van op `undefined` zetten: dan bestaat het veld echt niet, ook niet voor een `hasOwn`-controle
  // of een kopie van het plan, en een undo zet een plan zonder weergave exact terug.
  if (!isViewKey(plan.view)) delete plan.view
  return { plan, removedImages }
}

/** A Date from a Date or ISO string; now when it is missing or invalid (toISOString would throw). */
function validDate(v: unknown): Date {
  const d = v instanceof Date || typeof v === 'string' || typeof v === 'number' ? new Date(v) : new Date(NaN)
  return Number.isFinite(d.getTime()) ? d : new Date()
}

/** normalizePlanReport without the count, for callers that have nothing to tell the user. */
export const normalizePlan = (raw: FamilyPlan): FamilyPlan => normalizePlanReport(raw).plan

/**
 * Downscales every embedded image in a plan to max 1600 px (ADR-0003 punt 6), e.g. after
 * opening a file made elsewhere. Returns a new plan; the input is not changed.
 *
 * Expects a normalized plan: only data-URLs that the sanitizer accepted are touched, and
 * nothing is ever fetched (ADR-0001). An image that cannot be shrunk is kept as it is:
 * it is already safe, and dropping it would be data loss.
 */
export async function shrinkPlanImages(plan: FamilyPlan, codec?: ImageCodec): Promise<FamilyPlan> {
  // One decode per distinct image, also when it occurs several times.
  const cache = new Map<string, Promise<string>>()
  const shrink = (src: string) => {
    let p = cache.get(src)
    if (!p) {
      p = dataUrlToSafeImageDataUrl(src, codec).catch(() => src)
      cache.set(src, p)
    }
    return p
  }
  const shrinkHtml = async (html: string): Promise<string> => {
    if (!/<img\b/i.test(html)) return html
    // DOMParser documents are inert: images in them are not loaded, scripts do not run.
    const doc = new DOMParser().parseFromString(html, 'text/html')
    let changed = false
    for (const img of doc.querySelectorAll('img')) {
      const src = img.getAttribute('src')
      if (!isSafeImageDataUrl(src)) continue
      const next = await shrink(src)
      if (next !== src) {
        img.setAttribute('src', next)
        changed = true
      }
    }
    // Sanitize again: what goes back into the plan passes the same allowlist as an import.
    return changed ? sanitizeHtml(doc.body.innerHTML) : html
  }
  const out = structuredClone(plan)
  for (const aspect of out.aspects.flatMap((a) => [a, ...(a.subAspects ?? [])])) {
    for (const d of aspect.details) {
      d.content = await shrinkHtml(d.content)
      for (const sec of d.sections ?? []) sec.content = await shrinkHtml(sec.content)
    }
  }
  const photo = out.familyMember.photo
  if (isSafeImageDataUrl(photo)) out.familyMember.photo = await shrink(photo)
  return out
}

/**
 * Reads the old .gpl format (base64 of UTF-8 JSON) into raw, untrusted JSON. Writing .gpl is gone:
 * files are saved as .binnenzak (#10). Callers must pass the result through the import path of
 * src/format/gezinsplan.ts, which migrates and sanitizes it. Throws on invalid input.
 */
export function decodeGpl(text: string): unknown {
  return JSON.parse(decodeURIComponent(escape(atob(text.trim()))))
}

/** Parses and normalizes (= sanitizes) a .gpl file and reports removed images. Throws on invalid input. */
export function parseGplReport(text: string): NormalizeReport {
  const data = decodeGpl(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Geen geldig plan')
  return normalizePlanReport(data as FamilyPlan)
}

/** Parses and normalizes (= sanitizes) the contents of a .gpl file. Throws on invalid input. */
export const parseGpl = (text: string): FamilyPlan => parseGplReport(text).plan

export function examplePlan(): FamilyPlan {
  const plan = emptyPlan()
  plan.familyMember.name = 'Sam'
  const school = newAspect('School / Werk', COLORS[0], [
    '<strong>Situatie:</strong> 2de jaar ASO, secundair onderwijs Gent',
    '<strong>Sterke punten:</strong> Wiskunde, techniek, creatief',
    '<strong>Uitdagingen:</strong> Concentratie, lange teksten',
  ])
  school.subAspects = [
    newAspect('Vakken', '#FF8C8C', [
      '<strong>Sterke vakken:</strong> Wiskunde, Informatica, Tekenen',
      '<strong>Moeilijke vakken:</strong> Frans, Nederlands',
      '<strong>Weekrooster:</strong><table><tr><th>Dag</th><th>Vak</th></tr><tr><td>Maandag</td><td>Wiskunde</td></tr><tr><td>Woensdag</td><td>Informatica</td></tr><tr><td>Vrijdag</td><td>Tekenen</td></tr></table>',
    ]),
  ]
  const gezin = newAspect('Gezin & Vrienden', COLORS[1], [
    '<strong>Gezin:</strong> Woont met beide ouders en zus in Antwerpen',
    '<strong>Vrienden:</strong> Vaste groep van 4-5 vrienden uit school',
    '<strong>Contact:</strong> Warm gezin, goed sociaal contact',
    '<strong>Contactkaart ouders:</strong>' + qrImage('https://voorbeeld.example/contact/ouders'),
  ])
  gezin.details[2].startNewRow = false
  const gezondheid = newAspect('Gezondheid & Welzijn', COLORS[2], [
    '<strong>Gezondheid:</strong> Gezond, sport regelmatig (voetbal, skateboarden)',
    '<strong>Slaap & voeding:</strong> 8 uur slaap, gezonde voeding thuis',
    '<strong>Welzijn:</strong> Over het algemeen goed, soms onzeker',
  ])
  gezondheid.details[2].sections = [
    // eslint-disable-next-line binnenzak/geen-harde-teksten -- voorbeeldinhoud van het voorbeeldplan, geen interface-tekst (open punt in #15)
    { id: newId(), title: 'CAW', content: '<p>Ondersteuning voor mentaal welzijn en persoonlijke begeleiding.</p>' },
  ]
  const hobby = newAspect("Hobby's & Toekomst", COLORS[3], [
    "<strong>Hobby's:</strong> Voetbal, gaming, skateboarden",
    '<strong>Interesses:</strong> Computers, technologie, IT',
    '<strong>Doelen:</strong> HBO-IT opleiding, werken als IT-specialist',
  ])
  hobby.subAspects = [
    newAspect('Toekomstplannen', '#FFC08C', [
      '<strong>Volgende stap:</strong> Stage lopen bij een IT-bedrijf',
      '<strong>Begeleiding:</strong> Wekelijks contact met de studiecoach',
    ]),
  ]
  plan.aspects = [school, gezin, gezondheid, hobby]
  return plan
}

const PAGE_MM: Record<PageSize, { w: number; h: number }> = { A4: { w: 297, h: 210 }, A3: { w: 420, h: 297 } }

/** Paper size in millimetres for the chosen format and orientation. */
export const pageSizeMm = (size: PageSize, orientation: PageOrientation) => {
  const p = PAGE_MM[size]
  return orientation === 'landscape' ? p : { w: p.h, h: p.w }
}

export type Step = { kind: 'person' } | { kind: 'domain'; id: string } | { kind: 'review' }

export const stepsFor = (plan: FamilyPlan): Step[] => [
  { kind: 'person' },
  ...plan.aspects.map((a) => ({ kind: 'domain' as const, id: a.id })),
  { kind: 'review' },
]

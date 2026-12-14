import qrcode from 'qrcode-generator'
import type { FamilyPlan, LifeAspect, Detail, DetailSection, PageOrientation, PageSize } from './types'
import { COLORS } from './constants'

export const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2)

export const stripHtml = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

export const isEmptyHtml = (html: string): boolean =>
  !stripHtml(html) && !/<(img|table)\b/i.test(html)

export function qrImage(text: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const src = qr.createDataURL(6, 4)
  return `<img src="${src}" alt="QR-code: ${text}" />`
}

export function emptyPlan(): FamilyPlan {
  return {
    id: newId(),
    familyMember: { id: 'member-1', name: '', photo: undefined },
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
  return { id: newId(), title: 'Nieuwe kolom', content: '' }
}

/** Standard life domains offered when starting a plan. */
export const STANDARD_DOMAINS = [
  'School / Werk',
  'Gezin & Vrienden',
  'Gezondheid & Welzijn',
  'Vrije tijd',
  'Toekomst',
  'Wonen',
  'Financiën',
  'Netwerk & Hulpverlening',
]

export const nextColor = (plan: FamilyPlan): string => {
  const used = new Set(plan.aspects.map((a) => a.color.toLowerCase()))
  return COLORS.find((c) => !used.has(c.toLowerCase())) ?? COLORS[plan.aspects.length % COLORS.length]
}

/** Guiding questions for the step-by-step mode. */
export const GENERAL_QUESTIONS = [
  'Wat gaat goed',
  'Waar maken we ons zorgen over',
  'Wat willen we bereiken',
  'Wie kan helpen',
  'Afspraken',
  'Volgende stap',
]

const DOMAIN_QUESTIONS: { match: RegExp; questions: string[] }[] = [
  { match: /school|werk|studie|opleiding/i, questions: ['Huidige situatie', 'Sterke vakken', 'Moeilijke vakken', 'Aanwezigheid', 'Contactpersoon school'] },
  { match: /gezin|familie|vriend/i, questions: ['Woont bij', 'Belangrijke personen', 'Contact met familie', 'Vrienden'] },
  { match: /gezond|welzijn|zorg/i, questions: ['Lichamelijke gezondheid', 'Slaap & voeding', 'Hoe voelt de jongere zich', 'Betrokken hulpverlening'] },
  { match: /hobby|vrije tijd|sport/i, questions: ["Hobby's", 'Sport of vereniging', 'Wat geeft energie'] },
  { match: /toekomst|doel/i, questions: ['Dromen', 'Doelen', 'Wat is er nodig'] },
  { match: /wonen|huis/i, questions: ['Woonsituatie', 'Wat moet er veranderen'] },
  { match: /financ|geld/i, questions: ['Inkomen', 'Schulden', 'Budgetbegeleiding'] },
  { match: /netwerk|hulpverlen/i, questions: ['Betrokken diensten', 'Contactpersonen', 'Steunfiguren'] },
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

/** Normalizes plans from localStorage/.gpl files (old string details, missing ids, dates). */
export function normalizePlan(raw: FamilyPlan): FamilyPlan {
  const fixDetails = (details: (Detail | string)[]): Detail[] =>
    details.map((d) =>
      typeof d === 'string'
        ? { id: newId(), content: d }
        : { ...d, id: d.id || newId(), sections: d.sections?.map((s) => ({ ...s, id: s.id || newId() })) },
    )
  // Older versions reused ids like "detail-1"; make every id unique so editing targets one item.
  const seen = new Set<string>()
  const unique = (id: string) => {
    if (!id || seen.has(id)) id = newId()
    seen.add(id)
    return id
  }
  const fixAspect = (a: LifeAspect): LifeAspect => ({
    ...a,
    id: unique(a.id),
    details: fixDetails(a.details).map((d) => ({ ...d, id: unique(d.id) })),
    subAspects: a.subAspects?.map(fixAspect),
  })
  return {
    ...raw,
    familyMember: raw.familyMember ?? { id: 'member-1', name: '' },
    aspects: (raw.aspects ?? []).map(fixAspect),
    createdAt: new Date(raw.createdAt ?? Date.now()),
    updatedAt: new Date(raw.updatedAt ?? Date.now()),
  }
}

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
    '<strong>Contactkaart ouders:</strong>' + qrImage('https://example.com/contact/ouders'),
  ])
  gezin.details[2].startNewRow = false
  const gezondheid = newAspect('Gezondheid & Welzijn', COLORS[2], [
    '<strong>Gezondheid:</strong> Gezond, sport regelmatig (voetbal, skateboarden)',
    '<strong>Slaap & voeding:</strong> 8 uur slaap, gezonde voeding thuis',
    '<strong>Welzijn:</strong> Over het algemeen goed, soms onzeker',
  ])
  gezondheid.details[2].sections = [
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

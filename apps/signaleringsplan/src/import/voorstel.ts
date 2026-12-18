/*
 * Van de tekst van een Word-bestand naar een voorstel voor een signaleringsplan (#193).
 *
 * Puur: geen DOM, geen opslag, geen netwerk, geen logs. De invoer is al platte tekst (docx.ts), de
 * uitvoer is een voorstel dat de begeleider naast de originele tekst ziet en pas na bevestiging
 * wordt opgeslagen. Het algoritme raadt: het zegt dus nooit "dit is het plan", alleen "dit stellen
 * we voor".
 *
 * Eén regel houdt het hele ontwerp bij elkaar: er gaat geen tekst verloren. Elke regel komt terecht
 * in een fase (naam, omschrijving of item), in een contactpersoon, of bij "niet ingedeeld". Alleen
 * herkende labels ("Signalen:", "Wat doe ik?") en de kopregel van een contacttabel vallen weg: dat
 * zijn de woorden waaruit we de structuur afleiden, geen inhoud.
 */
import { EDITOR_LIMITS, SCHEMA_LIMITS, TONEN, type Contact, type Fase, type Lijst, type SignaleringsplanPayload, type Toon } from '../format/types'
import { TELEFOON_PATTERN } from '../format/validate'

/** Eén regel tekst uit het document. `kop`: een koptitel of een vetgedrukte regel. */
export interface Regel {
  tekst: string
  kop: boolean
}

/** Een tabel: rijen van cellen, elke cel met zijn regels. */
export interface Tabel {
  rijen: Regel[][][]
}

export type Blok = { soort: 'regel'; regel: Regel } | { soort: 'tabel'; tabel: Tabel }

export interface VoorstelFase {
  naam: string
  toon: Toon
  omschrijving: string
  signalen: string[]
  doen: string[]
  nietDoen: string[]
  triggers: string[]
}

export interface VoorstelContact {
  rol: string
  naam: string
  telefoon: string
  wanneer: string
}

export interface Voorstel {
  fasen: VoorstelFase[]
  contacten: VoorstelContact[]
  /** Tekst die we niet konden plaatsen, in de volgorde van het document. */
  nietIngedeeld: string[]
  /** De originele tekst, regel voor regel, voor de weergave naast het voorstel. */
  origineel: string[]
}

/* ---------- herkennen ---------- */

const KLEUREN: readonly [RegExp, Toon][] = [
  [/\bgroen(e)?\b/u, 'groen'],
  [/\b(oranje|geel|gele)\b/u, 'oranje'],
  [/\b(rood|rode)\b/u, 'rood'],
  [/\bblauw(e)?\b/u, 'blauw'],
  [/\bpaars(e)?\b/u, 'paars'],
  [/\b(grijs|grijze)\b/u, 'grijs'],
]

/** De toon van het eerste kleurwoord in de tekst, of null. Hoofdletters en accenten tellen niet. */
export function kleurWoord(tekst: string): Toon | null {
  const laag = tekst.toLowerCase()
  let beste: { toon: Toon; index: number } | null = null
  for (const [patroon, toon] of KLEUREN) {
    const m = patroon.exec(laag)
    if (m && (!beste || m.index < beste.index)) beste = { toon, index: m.index }
  }
  return beste?.toon ?? null
}

type Sectie = Lijst | 'contacten'

/** Volgorde telt: "wat doe ik niet" bevat ook "doe". */
const SECTIES: readonly [RegExp, Sectie][] = [
  [/\bniet\b|\bvermijd/u, 'nietDoen'],
  [/\b(trigger\w*|uitlokker\w*|lokt|aanleiding\w*)\b/u, 'triggers'],
  [/\b(contact\w*|bellen|telefoon\w*|bereikbaar\w*)\b/u, 'contacten'],
  [/\b(signa\w+|herken\w*|zie|tekenen|gedrag|kenmerk\w*)\b/u, 'signalen'],
  [/\b(doen|doe|doet|aanpak|helpt|handelen|ondersteuning|afspraken?)\b/u, 'doen'],
]

const woorden = (s: string) => s.split(/\s+/u).filter(Boolean).length

/** Een label als "Signalen:", "Wat doe ik?" of "Wat niet doen". Geeft de sectie en de tekst achter het label. */
export function sectieLabel(tekst: string): { sectie: Sectie; rest: string } | null {
  const dubbel = /^([^:]{1,40}?)\s*:\s*(.*)$/su.exec(tekst)
  const label = dubbel ? dubbel[1] : tekst
  const rest = dubbel ? dubbel[2] : ''
  if (woorden(label) > 5) return null
  // Zonder dubbele punt moet de hele regel een label zijn: één woord ("Signalen") of een vraag of
  // opdracht ("Wat doe ik?", "Wat niet doen"). Anders is "Hij schreeuwt niet" ineens een label.
  if (!dubbel && woorden(label) > 1 && !/^(wat|hoe|wie|waar)\b/iu.test(label)) return null
  const schoon = label.toLowerCase().replace(/[?!.]+$/u, '')
  for (const [patroon, sectie] of SECTIES) if (patroon.test(schoon)) return { sectie, rest: rest.trim() }
  return null
}

/** Is dit de kop van een fase? Een kleurwoord of "fase N", in een kop of een korte regel. */
export function faseKop(tekst: string, isKop: boolean): { naam: string; toon: Toon | null; rest: string } | null {
  const dubbel = /^(.{1,60}?)(?:\s*[:–—]\s*|\s+-\s+)(.+)$/su.exec(tekst)
  const kern = dubbel ? dubbel[1] : tekst
  const rest = dubbel ? dubbel[2].trim() : ''
  const toon = kleurWoord(kern)
  const isFaseWoord = /^fase\b/iu.test(kern)
  if (!toon && !isFaseWoord) return null
  if (!isKop && woorden(kern) > 5) return null
  return { naam: kern.trim(), toon, rest }
}

const HOOFD_KOPPEN = new Set(['rol', 'naam', 'telefoon', 'telefoonnummer', 'nummer', 'wanneer', 'contact', 'contactpersoon', 'gsm', 'bereikbaar'])
const isContactKoprij = (cellen: string[]) => cellen.length > 0 && cellen.every((c) => c === '' || HOOFD_KOPPEN.has(c.toLowerCase().replace(/[:.]+$/u, '')))

/** Besturingstekens en dubbele spaties weg: elk veld van het schema is één regel. */
// eslint-disable-next-line no-control-regex
const BESTURING = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu
export const schoon = (s: string): string => s.replace(BESTURING, ' ').replace(/\s+/gu, ' ').trim()

const kap = (s: string, max: number) => Array.from(s).slice(0, max).join('')
const lengte = (s: string) => Array.from(s).length

/* ---------- items ---------- */

export const escapeHtml = (s: string): string => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
export const itemHtml = (tekst: string): string => `<p>${escapeHtml(tekst)}</p>`

/** Past dit als item? Zichtbaar hoogstens 300 tekens (editor) en de html hoogstens 600 (schema). */
const itemPast = (tekst: string) => lengte(tekst) <= EDITOR_LIMITS.itemZichtbaar && lengte(itemHtml(tekst)) <= SCHEMA_LIMITS.itemHtml

/** Een lange regel wordt meerdere items, op woordgrenzen; er gaat niets verloren. */
export function splitsItem(tekst: string): string[] {
  if (itemPast(tekst)) return [tekst]
  const uit: string[] = []
  let huidig = ''
  const zetNeer = (stuk: string) => {
    // Een woord dat zelf te lang is (geen spaties): hard knippen.
    let rest = stuk
    while (!itemPast(rest)) {
      let n = Math.min(lengte(rest), EDITOR_LIMITS.itemZichtbaar)
      while (n > 1 && !itemPast(kap(rest, n))) n -= 1
      uit.push(kap(rest, n))
      rest = Array.from(rest).slice(n).join('')
    }
    huidig = rest
  }
  for (const woord of tekst.split(' ')) {
    const kandidaat = huidig ? `${huidig} ${woord}` : woord
    if (itemPast(kandidaat)) huidig = kandidaat
    else {
      if (huidig) uit.push(huidig)
      huidig = ''
      zetNeer(woord)
    }
  }
  if (huidig) uit.push(huidig)
  return uit
}

/* ---------- contacten ---------- */

const TELEFOON_ZOEK = /\+?\(?\d[\d ()./-]{5,28}\d/u

export function contactVan(tekst: string): VoorstelContact | null {
  const m = TELEFOON_ZOEK.exec(tekst)
  let telefoon = ''
  let zonder = tekst
  if (m && (m[0].match(/\d/gu)?.length ?? 0) >= 7 && TELEFOON_PATTERN.test(m[0]) && lengte(m[0]) <= SCHEMA_LIMITS.telefoon) {
    telefoon = m[0].trim()
    zonder = tekst.replace(m[0], ' | ')
  }
  const stukken = zonder
    .split('|')
    .map((s) => s.replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/gu, ''))
    .filter(Boolean)
  let rol = ''
  let naam = ''
  let wanneer = ''
  if (stukken.length === 1) {
    // "Ouders: bellen bij rood": links de rol, rechts wanneer.
    const d = telefoon === '' ? /^([^:]{1,80}?)\s*:\s*(.+)$/su.exec(stukken[0]) : null
    if (d) [rol, wanneer] = [d[1], d[2]]
    else rol = stukken[0]
  } else if (stukken.length === 2) {
    ;[rol, wanneer] = stukken
  } else {
    ;[rol = '', naam = '', wanneer = ''] = stukken
    if (stukken.length > 3) wanneer = stukken.slice(2).join(' | ')
  }
  // Een regel zonder nummer en zonder "rol: wanneer" is geen contactpersoon maar gewone tekst.
  if (telefoon === '' && !wanneer) return null
  if (lengte(rol) > SCHEMA_LIMITS.rol || lengte(naam) > SCHEMA_LIMITS.naam || lengte(wanneer) > SCHEMA_LIMITS.wanneer) return null
  if (!rol && !naam && !telefoon && !wanneer) return null
  return { rol, naam, telefoon, wanneer }
}

/* ---------- de bouwer ---------- */

interface Bouw {
  fasen: VoorstelFase[]
  contacten: VoorstelContact[]
  niet: string[]
  fase: VoorstelFase | null
  sectie: Sectie | null
  /** De eerstvolgende vrije regel direct na een kop mag de omschrijving zijn. */
  wachtOpOmschrijving: boolean
}

function nieuweFase(b: Bouw, naam: string, toon: Toon | null): VoorstelFase | null {
  if (b.fasen.length >= EDITOR_LIMITS.fasenMax) return null
  const gebruikt = new Set(b.fasen.map((f) => f.toon))
  // Zonder kleurwoord de eerste toon die nog vrij is, in de volgorde van "Fase toevoegen" (spec §2.2).
  const t = toon && !gebruikt.has(toon) ? toon : (TONEN.find((x) => !gebruikt.has(x)) ?? toon ?? 'grijs')
  const f: VoorstelFase = { naam: kap(naam, SCHEMA_LIMITS.faseNaam), toon: t, omschrijving: '', signalen: [], doen: [], nietDoen: [], triggers: [] }
  b.fasen.push(f)
  b.fase = f
  b.sectie = null
  b.wachtOpOmschrijving = true
  // Een naam die we moesten inkorten: de volledige regel blijft zichtbaar bij "niet ingedeeld".
  if (lengte(naam) > SCHEMA_LIMITS.faseNaam) b.niet.push(naam)
  return f
}

function voegToe(b: Bouw, tekst: string) {
  if (b.sectie === 'contacten') {
    const c = contactVan(tekst)
    if (c && b.contacten.length < EDITOR_LIMITS.contacten) b.contacten.push(c)
    else b.niet.push(tekst)
    return
  }
  const f = b.fase
  if (f && b.sectie) {
    const stukken = splitsItem(tekst)
    if (f[b.sectie].length + stukken.length <= EDITOR_LIMITS.itemsPerLijst) f[b.sectie].push(...stukken)
    else b.niet.push(tekst)
    return
  }
  if (f && b.wachtOpOmschrijving && lengte(tekst) <= SCHEMA_LIMITS.omschrijving) {
    f.omschrijving = tekst
    b.wachtOpOmschrijving = false
    return
  }
  b.niet.push(tekst)
}

function verwerk(b: Bouw, regel: Regel) {
  const tekst = schoon(regel.tekst)
  if (!tekst) return
  const label = sectieLabel(tekst)
  if (label) {
    b.sectie = label.sectie
    b.wachtOpOmschrijving = false
    if (label.rest) voegToe(b, label.rest)
    return
  }
  const kop = faseKop(tekst, regel.kop)
  if (kop && b.fasen.length < EDITOR_LIMITS.fasenMax) {
    nieuweFase(b, kop.naam, kop.toon)
    if (kop.rest) voegToe(b, kop.rest)
    return
  }
  // Een kop buiten de zes fasen: de tekst blijft zichtbaar, en de volgende regels ook (ze horen er
  // waarschijnlijk bij, maar zonder fase eindigen ze bij "niet ingedeeld").
  if (kop) {
    b.fase = null
    b.sectie = null
  }
  voegToe(b, tekst)
}

const kolomLabel = (cel: Regel[]) => schoon(cel.map((r) => r.tekst).join(' '))

function verwerkTabel(b: Bouw, tabel: Tabel) {
  const rijen = tabel.rijen
  if (rijen.length === 0) return
  const kop = rijen[0].map(kolomLabel)
  const faseKolommen = kop.map((c, i) => ({ c, i })).filter(({ c }) => c !== '' && faseKop(c, true) !== null)
  // Kolomtabel: de eerste rij bestaat (op een lege of labelcel na) uit fasen. Elke volgende rij is
  // een soort inhoud (Signalen, Wat doe ik, ...), elke kolom een fase.
  if (faseKolommen.length >= 2 && faseKolommen.length >= kop.filter(Boolean).length - 1) {
    const fasen = new Map<number, VoorstelFase | null>()
    for (const { c, i } of faseKolommen) {
      const k = faseKop(c, true)!
      fasen.set(i, nieuweFase(b, k.naam, k.toon))
      if (k.rest) voegToe(b, k.rest)
    }
    const labelKolom = fasen.has(0) ? -1 : 0
    // Een kopcel zonder fase maar met tekst (bijvoorbeeld "Fase"): herkende woorden, anders inhoud.
    for (let i = 0; i < kop.length; i++) {
      if (!fasen.has(i) && kop[i] && !sectieLabel(kop[i]) && !isContactKoprij([kop[i]])) b.niet.push(kop[i])
    }
    for (const rij of rijen.slice(1)) {
      let sectie: Sectie | null = null
      if (labelKolom >= 0 && rij[labelKolom]) {
        const tekst = kolomLabel(rij[labelKolom])
        const l = sectieLabel(tekst) ?? sectieLabel(`${tekst}:`)
        if (l) {
          sectie = l.sectie
          // De tekst achter de dubbele punt hoort bij geen enkele kolom in het bijzonder: ze gaat naar "niet ingedeeld".
          if (l.rest) b.niet.push(l.rest)
        } else b.niet.push(tekst)
      }
      rij.forEach((cel, i) => {
        if (i === labelKolom) return
        b.fase = fasen.get(i) ?? null
        b.sectie = sectie
        b.wachtOpOmschrijving = false
        for (const r of cel) verwerk(b, r)
      })
    }
    b.fase = null
    b.sectie = null
    return
  }
  // Gewone tabel: rij voor rij, cel voor cel. In een contactensectie wordt een rij één contactpersoon.
  for (const rij of rijen) {
    const cellen = rij.map(kolomLabel)
    if (b.sectie === 'contacten') {
      if (isContactKoprij(cellen)) continue
      const tekst = cellen.filter(Boolean).join(' | ')
      if (tekst) voegToe(b, tekst)
      continue
    }
    for (const cel of rij) for (const r of cel) verwerk(b, r)
  }
}

export function maakVoorstel(blokken: Blok[]): Voorstel {
  const b: Bouw = { fasen: [], contacten: [], niet: [], fase: null, sectie: null, wachtOpOmschrijving: false }
  const origineel: string[] = []
  for (const blok of blokken) {
    if (blok.soort === 'regel') {
      const t = schoon(blok.regel.tekst)
      if (t) origineel.push(t)
      verwerk(b, blok.regel)
    } else {
      for (const rij of blok.tabel.rijen) {
        const t = rij.map(kolomLabel).filter(Boolean).join(' | ')
        if (t) origineel.push(t)
      }
      verwerkTabel(b, blok.tabel)
    }
  }
  return { fasen: b.fasen, contacten: b.contacten, nietIngedeeld: b.niet, origineel }
}

/* ---------- van voorstel naar plan ---------- */

export interface PlanTeksten {
  nietIngedeeldNaam: string
  nietIngedeeldOmschrijving: string
}

export type PlanUitkomst = { soort: 'plan'; plan: SignaleringsplanPayload } | { soort: 'leeg' } | { soort: 'teVeel' }

/**
 * Het plan dat uit het voorstel volgt. `metNietIngedeeld`: de niet-ingedeelde tekst komt als
 * aparte grijze fase(n) mee (standaard), anders laat de begeleider ze bewust weg. Een plan zonder
 * enige fase bestaat niet (schema): dan `leeg`. Past de tekst niet in de twaalf fasen van het
 * schema, dan `teVeel`: liever niets bewaren dan tekst kwijtraken.
 */
export function naarPlan(v: Voorstel, metNietIngedeeld: boolean, teksten: PlanTeksten, newId: () => string): PlanUitkomst {
  const item = (tekst: string) => ({ id: newId(), html: itemHtml(tekst) })
  const fasen: Fase[] = v.fasen.map((f) => ({
    id: newId(),
    naam: f.naam,
    toon: f.toon,
    ...(f.omschrijving ? { omschrijving: f.omschrijving } : {}),
    signalen: f.signalen.map(item),
    doen: f.doen.map(item),
    nietDoen: f.nietDoen.map(item),
    triggers: f.triggers.map(item),
  }))
  if (metNietIngedeeld && v.nietIngedeeld.length > 0) {
    const stukken = v.nietIngedeeld.flatMap(splitsItem)
    for (let i = 0; i < stukken.length; i += EDITOR_LIMITS.itemsPerLijst) {
      const n = i / EDITOR_LIMITS.itemsPerLijst + 1
      fasen.push({
        id: newId(),
        naam: n === 1 ? teksten.nietIngedeeldNaam : `${teksten.nietIngedeeldNaam} (${n})`,
        toon: 'grijs',
        omschrijving: teksten.nietIngedeeldOmschrijving,
        signalen: stukken.slice(i, i + EDITOR_LIMITS.itemsPerLijst).map(item),
        doen: [],
        nietDoen: [],
        triggers: [],
      })
    }
  }
  if (fasen.length === 0) return { soort: 'leeg' }
  if (fasen.length > SCHEMA_LIMITS.fasenMax) return { soort: 'teVeel' }
  const contacten: Contact[] = v.contacten.map((c) => ({
    id: newId(),
    rol: c.rol,
    ...(c.naam ? { naam: c.naam } : {}),
    ...(c.telefoon ? { telefoon: c.telefoon } : {}),
    ...(c.wanneer ? { wanneer: c.wanneer } : {}),
    faseIds: [],
  }))
  return { soort: 'plan', plan: { kop: { id: newId(), voornaam: '' }, fasen, contacten } }
}


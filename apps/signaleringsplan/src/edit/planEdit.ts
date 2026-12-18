/*
 * Bewerkingen op het plan (#180): puur, zonder DOM of opslag. Elke functie geeft een nieuw plan terug
 * (of hetzelfde object als er niets te doen valt) en houdt zich aan de editorlimieten van spec §2
 * en §3.3. Fasen zijn toe te voegen, te herordenen, van toon te wijzigen en te verwijderen (B-62,
 * B-66, spec §2.2), met 1 tot 6 fasen in de editor.
 */
import { codePoints } from '@binnenzak/core'
import { visibleLength } from '@binnenzak/richtext'
import { TELEFOON_PATTERN } from '../format/validate'
import { EDITOR_LIMITS, LIJSTEN, SCHEMA_LIMITS, TONEN, type Contact, type Fase, type Item, type Lijst, type Toon, type SignaleringsplanPayload } from '../format/types'

/** Zichtbare tekens vanaf waar de teller verschijnt (spec §2.3). */
export const TELLER_VANAF = 250

// Besturingstekens zijn in een veld van één regel verboden (schema `regel`). Bewust een tekenklasse met besturingstekens.
// eslint-disable-next-line no-control-regex
const BESTURING = /[\u0000-\u001F\u007F]/gu

/** Een tekst van één regel: besturingstekens (ook een regelbreuk uit plakken) worden spaties. */
export const naarRegel = (s: string): string => s.replace(BESTURING, ' ')

/** Kapt af op een aantal codepunten, nooit midden in een teken. Voor velden waar kappen veilig is. */
export const kap = (s: string, max: number): string => Array.from(s).slice(0, max).join('')

export type KopVeld = 'voornaam' | 'achternaam' | 'opgesteldDoor'
export const KOP_MAX: Record<KopVeld, number> = {
  voornaam: SCHEMA_LIMITS.voornaam,
  achternaam: SCHEMA_LIMITS.achternaam,
  opgesteldDoor: SCHEMA_LIMITS.opgesteldDoor,
}

export function setKopTekst(plan: SignaleringsplanPayload, veld: KopVeld, waarde: string): SignaleringsplanPayload {
  const tekst = kap(naarRegel(waarde), KOP_MAX[veld])
  return { ...plan, kop: { ...plan.kop, [veld]: tekst } }
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/

/** Een datumveld: leeg wordt `null`; een waarde die geen JJJJ-MM-DD is, wordt genegeerd (het plan blijft). */
export function setKopDatum(plan: SignaleringsplanPayload, veld: 'opgesteldOp' | 'evaluatieOp', waarde: string): SignaleringsplanPayload {
  if (waarde === '') return { ...plan, kop: { ...plan.kop, [veld]: null } }
  if (!DATUM.test(waarde)) return plan
  return { ...plan, kop: { ...plan.kop, [veld]: waarde } }
}

/** Is de datum van de volgende evaluatie voorbij? Vergelijking van JJJJ-MM-DD als tekst klopt. */
export const evaluatieVoorbij = (evaluatieOp: string | null | undefined, vandaag: string): boolean =>
  typeof evaluatieOp === 'string' && DATUM.test(evaluatieOp) && evaluatieOp < vandaag

export type NaamFout = 'leeg' | 'teLang' | 'besturing'

/** Waarom een naam niet kan (spec §2.2: 1 tot 40 tekens, één regel). Null als hij geldig is. */
export function faseNaamFout(naam: string): NaamFout | null {
  if (naam.trim() === '') return 'leeg'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/u.test(naam)) return 'besturing'
  if (codePoints(naam) > SCHEMA_LIMITS.faseNaam) return 'teLang'
  return null
}

/** Hernoemt een fase. Een ongeldige naam verandert niets (het plan blijft hetzelfde object). */
export function renameFase(plan: SignaleringsplanPayload, faseId: string, naam: string): SignaleringsplanPayload {
  if (faseNaamFout(naam) !== null) return plan
  return mapFase(plan, faseId, (f) => (f.naam === naam ? f : { ...f, naam }))
}

export function setOmschrijving(plan: SignaleringsplanPayload, faseId: string, tekst: string): SignaleringsplanPayload {
  const omschrijving = kap(naarRegel(tekst), SCHEMA_LIMITS.omschrijving)
  return mapFase(plan, faseId, (f) => ({ ...f, omschrijving }))
}

function mapFase(plan: SignaleringsplanPayload, faseId: string, fn: (f: Fase) => Fase): SignaleringsplanPayload {
  let veranderd = false
  const fasen = plan.fasen.map((f) => {
    if (f.id !== faseId) return f
    const n = fn(f)
    if (n !== f) veranderd = true
    return n
  })
  return veranderd ? { ...plan, fasen } : plan
}

function mapLijst(plan: SignaleringsplanPayload, faseId: string, lijst: Lijst, fn: (items: Item[]) => Item[]): SignaleringsplanPayload {
  return mapFase(plan, faseId, (f) => {
    const items = fn(f[lijst])
    return items === f[lijst] ? f : { ...f, [lijst]: items }
  })
}

/** Mag er nog een item bij? De editor laat hoogstens 20 per lijst toe (spec §2.3). */
export const kanItemToevoegen = (fase: Fase, lijst: Lijst): boolean => fase[lijst].length < EDITOR_LIMITS.itemsPerLijst

export function addItem(plan: SignaleringsplanPayload, faseId: string, lijst: Lijst, id: string): SignaleringsplanPayload {
  return mapLijst(plan, faseId, lijst, (items) =>
    items.length >= EDITOR_LIMITS.itemsPerLijst ? items : [...items, { id, html: '' }],
  )
}

/** Zou deze HTML in een item passen? 300 zichtbare tekens (editor) en 600 tekens HTML (schema). */
export const itemPast = (html: string): boolean =>
  visibleLength(html) <= EDITOR_LIMITS.itemZichtbaar && codePoints(html) <= SCHEMA_LIMITS.itemHtml

export function setItemHtml(plan: SignaleringsplanPayload, faseId: string, lijst: Lijst, itemId: string, html: string): SignaleringsplanPayload {
  // Waarom weigeren en niet kappen: de editor kapt nooit stil af (spec §2.3).
  // Dezelfde regel als limietExtensie: een item dat er al boven zit (extern bestand) mag korter worden.
  return mapLijst(plan, faseId, lijst, (items) => {
    const huidig = items.find((i) => i.id === itemId)
    if (!huidig || huidig.html === html) return items
    const nietGroter = visibleLength(html) <= visibleLength(huidig.html) && codePoints(html) <= codePoints(huidig.html)
    if (!itemPast(html) && !nietGroter) return items
    return items.map((i) => (i.id === itemId ? { ...i, html } : i))
  })
}

export function removeItem(plan: SignaleringsplanPayload, faseId: string, lijst: Lijst, itemId: string): SignaleringsplanPayload {
  return mapLijst(plan, faseId, lijst, (items) => (items.some((i) => i.id === itemId) ? items.filter((i) => i.id !== itemId) : items))
}

/** Verplaatst een item een plaats (-1 omhoog, +1 omlaag): het alternatief voor slepen (WCAG 2.5.7). */
export function moveItem(plan: SignaleringsplanPayload, faseId: string, lijst: Lijst, itemId: string, richting: -1 | 1): SignaleringsplanPayload {
  return mapLijst(plan, faseId, lijst, (items) => {
    const van = items.findIndex((i) => i.id === itemId)
    const naar = van + richting
    if (van < 0 || naar < 0 || naar >= items.length) return items
    const kopie = items.slice()
    ;[kopie[van], kopie[naar]] = [kopie[naar]!, kopie[van]!]
    return kopie
  })
}

/**
 * Zet een item op een plek in een (andere) cel van de matrix: het doel van slepen en van het
 * menu "Verplaatsen naar" (#222, WCAG 2.5.7). `index` is de plek in de lijst van het doel zonder het
 * item zelf; buiten het bereik wordt achteraan of vooraan. Is de doellijst vol (editor: 20), dan
 * verandert er niets, behalve bij herordenen in dezelfde lijst. Een onbekend item of doel: hetzelfde object.
 */
export function moveItemNaar(plan: SignaleringsplanPayload, itemId: string, naarFaseId: string, naarLijst: Lijst, index: number): SignaleringsplanPayload {
  let vanFase: Fase | undefined
  let vanLijst: Lijst | undefined
  let item: Item | undefined
  for (const f of plan.fasen) {
    for (const l of LIJSTEN) {
      const gevonden = f[l].find((i) => i.id === itemId)
      if (gevonden) {
        vanFase = f
        vanLijst = l
        item = gevonden
      }
    }
  }
  const naarFase = plan.fasen.find((f) => f.id === naarFaseId)
  if (!vanFase || !vanLijst || !item || !naarFase) return plan
  const zelfde = vanFase.id === naarFase.id && vanLijst === naarLijst
  if (!zelfde && !kanItemToevoegen(naarFase, naarLijst)) return plan
  const vanIndex = vanFase[vanLijst].findIndex((i) => i.id === itemId)
  const doelZonder = naarFase[naarLijst].filter((i) => i.id !== itemId)
  const plek = Math.max(0, Math.min(index, doelZonder.length))
  if (zelfde && plek === vanIndex) return plan
  const doel = [...doelZonder.slice(0, plek), item, ...doelZonder.slice(plek)]
  return {
    ...plan,
    fasen: plan.fasen.map((f) => {
      let n = f
      if (f.id === vanFase.id && !zelfde) n = { ...n, [vanLijst]: f[vanLijst].filter((i) => i.id !== itemId) }
      if (f.id === naarFase.id) n = { ...n, [naarLijst]: doel }
      return n
    }),
  }
}

/** Zet een fase op een plek in de volgorde (slepen van een rij). Buiten het bereik: aan het einde of begin. */
export function moveFaseNaar(plan: SignaleringsplanPayload, faseId: string, index: number): SignaleringsplanPayload {
  const van = plan.fasen.findIndex((f) => f.id === faseId)
  if (van < 0) return plan
  const plek = Math.max(0, Math.min(index, plan.fasen.length - 1))
  if (plek === van) return plan
  const fasen = plan.fasen.slice()
  const [fase] = fasen.splice(van, 1)
  fasen.splice(plek, 0, fase!)
  return { ...plan, fasen }
}

/** Mag er nog een fase bij? De editor laat hoogstens 6 fasen toe (spec §2.2). */
export const kanFaseToevoegen = (plan: SignaleringsplanPayload): boolean => plan.fasen.length < EDITOR_LIMITS.fasenMax

/** Mag deze fase weg? Nooit de laatste overblijvende (spec §2.2). */
export const kanFaseVerwijderen = (plan: SignaleringsplanPayload): boolean => plan.fasen.length > SCHEMA_LIMITS.fasenMin

/** De eerste toon die nog niet gebruikt wordt, in de vaste volgorde van spec §2.2. */
export function volgendeToon(plan: SignaleringsplanPayload): Toon {
  const gebruikt = new Set(plan.fasen.map((f) => f.toon))
  return TONEN.find((x) => !gebruikt.has(x)) ?? TONEN[plan.fasen.length % TONEN.length]!
}

/** Voegt achteraan een lege fase toe met de volgende toon en de naam van die toon. Op de limiet verandert er niets. */
export function addFase(plan: SignaleringsplanPayload, id: string, naam: (toon: Toon) => string): SignaleringsplanPayload {
  if (!kanFaseToevoegen(plan)) return plan
  const toon = volgendeToon(plan)
  const fase: Fase = { id, naam: naam(toon), toon, signalen: [], doen: [], nietDoen: [], triggers: [] }
  return { ...plan, fasen: [...plan.fasen, fase] }
}

/** Verwijdert een fase, behalve de laatste. De `faseIds` van contactpersonen blijven staan (spec §4.2 C3). */
export function removeFase(plan: SignaleringsplanPayload, faseId: string): SignaleringsplanPayload {
  if (!kanFaseVerwijderen(plan) || !plan.fasen.some((f) => f.id === faseId)) return plan
  return { ...plan, fasen: plan.fasen.filter((f) => f.id !== faseId) }
}

/** Verplaatst een fase een plaats (-1 eerder, +1 later): het alternatief voor slepen (WCAG 2.5.7). */
export function moveFase(plan: SignaleringsplanPayload, faseId: string, richting: -1 | 1): SignaleringsplanPayload {
  const van = plan.fasen.findIndex((f) => f.id === faseId)
  const naar = van + richting
  if (van < 0 || naar < 0 || naar >= plan.fasen.length) return plan
  const fasen = plan.fasen.slice()
  ;[fasen[van], fasen[naar]] = [fasen[naar]!, fasen[van]!]
  return { ...plan, fasen }
}

/** Wijzigt de toon. De editor laat geen toon toe die een andere fase al heeft (spec §2.2). */
export function setToon(plan: SignaleringsplanPayload, faseId: string, toon: Toon): SignaleringsplanPayload {
  if (!TONEN.includes(toon)) return plan
  if (plan.fasen.some((f) => f.id !== faseId && f.toon === toon)) return plan
  return mapFase(plan, faseId, (f) => (f.toon === toon ? f : { ...f, toon }))
}

/* Contactpersonen (#181, spec §2.4). Dezelfde regels als bij items: puur, hetzelfde object als er niets te doen valt. */

export type ContactVeld = 'rol' | 'naam' | 'wanneer'
const CONTACT_MAX: Record<ContactVeld, number> = { rol: SCHEMA_LIMITS.rol, naam: SCHEMA_LIMITS.naam, wanneer: SCHEMA_LIMITS.wanneer }

/** Mag er nog een contactpersoon bij? De editor laat hoogstens 20 toe (spec §2.4). */
export const kanContactToevoegen = (plan: SignaleringsplanPayload): boolean => plan.contacten.length < EDITOR_LIMITS.contacten


export type TelefoonFout = 'ongeldig'

/** Tijdens het typen: precies de regel van het schema (TELEFOON_PATTERN, 30 tekens). Een eerste '+' of '(' is dus geen fout. */
export function telefoonSchemaFout(nummer: string): TelefoonFout | null {
  return TELEFOON_PATTERN.test(nummer) && codePoints(nummer) <= SCHEMA_LIMITS.telefoon ? null : 'ongeldig'
}

/** Bij het verlaten van het veld: schema-regel en minstens één cijfer. Null als het geldig of leeg is. */
export function telefoonFout(nummer: string): TelefoonFout | null {
  if (nummer === '') return null
  return telefoonSchemaFout(nummer) ?? (/\d/u.test(nummer) ? null : 'ongeldig')
}

export function addContact(plan: SignaleringsplanPayload, id: string): SignaleringsplanPayload {
  if (!kanContactToevoegen(plan)) return plan
  return { ...plan, contacten: [...plan.contacten, { id, rol: '', naam: '', telefoon: '', wanneer: '', faseIds: [] }] }
}

/** Zet terug op de oorspronkelijke plaats (ongedaan maken van verwijderen). Een ID dat al bestaat of de limiet verandert niets. */
export function restoreContact(plan: SignaleringsplanPayload, contact: Contact, index: number): SignaleringsplanPayload {
  if (!kanContactToevoegen(plan) || plan.contacten.some((c) => c.id === contact.id)) return plan
  const contacten = plan.contacten.slice()
  contacten.splice(Math.min(Math.max(index, 0), contacten.length), 0, contact)
  return { ...plan, contacten }
}

function mapContact(plan: SignaleringsplanPayload, id: string, fn: (c: Contact) => Contact): SignaleringsplanPayload {
  let veranderd = false
  const contacten = plan.contacten.map((c) => {
    if (c.id !== id) return c
    const n = fn(c)
    if (n !== c) veranderd = true
    return n
  })
  return veranderd ? { ...plan, contacten } : plan
}

export function setContactTekst(plan: SignaleringsplanPayload, id: string, veld: ContactVeld, waarde: string): SignaleringsplanPayload {
  const tekst = kap(naarRegel(waarde), CONTACT_MAX[veld])
  return mapContact(plan, id, (c) => (c[veld] === tekst ? c : { ...c, [veld]: tekst }))
}

/** Een ongeldig nummer verandert niets: het komt nooit in het plan. */
export function setContactTelefoon(plan: SignaleringsplanPayload, id: string, nummer: string): SignaleringsplanPayload {
  if (telefoonSchemaFout(nummer) !== null) return plan
  return mapContact(plan, id, (c) => (c.telefoon === nummer ? c : { ...c, telefoon: nummer }))
}

/** Een fase aan of uit voor een contactpersoon. Verweesde ID's blijven staan (spec §4.2 C3). */
export function setContactFase(plan: SignaleringsplanPayload, id: string, faseId: string, aan: boolean): SignaleringsplanPayload {
  return mapContact(plan, id, (c) => {
    const heeft = c.faseIds.includes(faseId)
    if (heeft === aan) return c
    if (aan && c.faseIds.length >= SCHEMA_LIMITS.faseIdsPerContact) return c
    return { ...c, faseIds: aan ? [...c.faseIds, faseId] : c.faseIds.filter((f) => f !== faseId) }
  })
}

export function removeContact(plan: SignaleringsplanPayload, id: string): SignaleringsplanPayload {
  return plan.contacten.some((c) => c.id === id) ? { ...plan, contacten: plan.contacten.filter((c) => c.id !== id) } : plan
}

/** Verplaatst een contactpersoon een plaats (-1 omhoog, +1 omlaag): het alternatief voor slepen (WCAG 2.5.7). */
export function moveContact(plan: SignaleringsplanPayload, id: string, richting: -1 | 1): SignaleringsplanPayload {
  const van = plan.contacten.findIndex((c) => c.id === id)
  const naar = van + richting
  if (van < 0 || naar < 0 || naar >= plan.contacten.length) return plan
  const contacten = plan.contacten.slice()
  ;[contacten[van], contacten[naar]] = [contacten[naar]!, contacten[van]!]
  return { ...plan, contacten }
}

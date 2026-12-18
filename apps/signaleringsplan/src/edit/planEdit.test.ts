import { describe, expect, it } from 'vitest'
import { addContact, moveContact, removeContact, restoreContact, setContactFase, setContactTelefoon, telefoonFout, addFase, kanFaseToevoegen, kanFaseVerwijderen, moveFase, removeFase, setToon, addItem, evaluatieVoorbij, faseNaamFout, itemPast, moveItem, moveItemNaar, moveFaseNaar, removeItem, renameFase, setItemHtml, setKopDatum, setKopTekst, setOmschrijving } from './planEdit'
import { isValidPayloadV1 } from '../format/validate'
import { EDITOR_LIMITS, SCHEMA_LIMITS, type SignaleringsplanPayload } from '../format/types'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const plan = (): SignaleringsplanPayload => ({
  kop: { id: uuid(1), voornaam: 'Sam' },
  fasen: ['groen', 'oranje', 'rood'].map((toon, i) => ({
    id: uuid(10 + i),
    naam: toon,
    toon: toon as 'groen',
    signalen: [],
    doen: [],
    nietDoen: [],
    triggers: [],
  })),
  contacten: [],
})
const F = uuid(10)

describe('fasen', () => {
  // Vervangt de test "de module kent geen manier om een fase te verwijderen of toe te voegen":
  // dat oude criterium is vervallen door B-62 en B-66 (PO).
  it('toevoegen: eerste ongebruikte toon, naam van de toon, hoogstens 6', () => {
    let p = plan()
    const naam = (toon: string) => `N-${toon}`
    p = addFase(p, uuid(20), naam)
    expect(p.fasen[3]).toMatchObject({ id: uuid(20), toon: 'blauw', naam: 'N-blauw', signalen: [] })
    p = addFase(addFase(p, uuid(21), naam), uuid(22), naam)
    expect(p.fasen.map((f) => f.toon)).toEqual(['groen', 'oranje', 'rood', 'blauw', 'paars', 'grijs'])
    expect(kanFaseToevoegen(p)).toBe(false)
    expect(addFase(p, uuid(23), naam)).toBe(p)
    expect(isValidPayloadV1(p)).toBe(true)
  })

  it('verwijderen: nooit de laatste, en onbekende id verandert niets', () => {
    const p = plan()
    const n = removeFase(p, uuid(11))
    expect(n.fasen.map((f) => f.toon)).toEqual(['groen', 'rood'])
    expect(removeFase(p, uuid(99))).toBe(p)
    const een = removeFase(removeFase(p, uuid(11)), uuid(12))
    expect(een.fasen).toHaveLength(1)
    expect(kanFaseVerwijderen(een)).toBe(false)
    expect(removeFase(een, uuid(10))).toBe(een)
  })

  it('verplaatsen: wisselt buren en houdt zich aan de grenzen', () => {
    const p = plan()
    expect(moveFase(p, uuid(10), 1).fasen.map((f) => f.toon)).toEqual(['oranje', 'groen', 'rood'])
    expect(moveFase(p, uuid(12), -1).fasen.map((f) => f.toon)).toEqual(['groen', 'rood', 'oranje'])
    expect(moveFase(p, uuid(10), -1)).toBe(p)
    expect(moveFase(p, uuid(12), 1)).toBe(p)
  })

  it('toon wijzigen: alleen naar een toon die geen andere fase heeft', () => {
    const p = plan()
    expect(setToon(p, uuid(10), 'blauw').fasen[0]!.toon).toBe('blauw')
    expect(setToon(p, uuid(10), 'rood')).toBe(p)
    expect(setToon(p, uuid(10), 'groen')).toBe(p)
    expect(setToon(p, uuid(10), 'bruin' as 'groen')).toBe(p)
  })

  it('hernoemen binnen de limieten van het schema', () => {
    const p = plan()
    const naam40 = 'a'.repeat(SCHEMA_LIMITS.faseNaam)
    const n = renameFase(p, F, naam40)
    expect(n.fasen[0]!.naam).toBe(naam40)
    expect(isValidPayloadV1(n)).toBe(true)
    expect(renameFase(p, F, 'é')).not.toBe(p)
    // 40 emoji zijn 40 codepunten: past; 41 niet.
    expect(faseNaamFout('😀'.repeat(40))).toBeNull()
    expect(faseNaamFout('😀'.repeat(41))).toBe('teLang')
  })

  it('een ongeldige naam verandert niets', () => {
    const p = plan()
    expect(faseNaamFout('')).toBe('leeg')
    expect(faseNaamFout('   ')).toBe('leeg')
    expect(faseNaamFout('a\nb')).toBe('besturing')
    expect(renameFase(p, F, '')).toBe(p)
    expect(renameFase(p, F, 'a'.repeat(41))).toBe(p)
    expect(renameFase(p, F, 'a\nb')).toBe(p)
  })

  it('de omschrijving wordt op één regel en hoogstens 200 tekens gehouden', () => {
    const n = setOmschrijving(plan(), F, `a\nb${'c'.repeat(300)}`)
    expect(n.fasen[0]!.omschrijving!.startsWith('a b')).toBe(true)
    expect(Array.from(n.fasen[0]!.omschrijving!).length).toBe(SCHEMA_LIMITS.omschrijving)
    expect(isValidPayloadV1(n)).toBe(true)
  })
})

describe('kop', () => {
  it('tekst wordt begrensd en blijft één regel; datums volgen JJJJ-MM-DD', () => {
    let p = setKopTekst(plan(), 'voornaam', `Sam\nX${'y'.repeat(100)}`)
    expect(Array.from(p.kop.voornaam).length).toBe(SCHEMA_LIMITS.voornaam)
    expect(p.kop.voornaam).not.toMatch(/\n/)
    p = setKopDatum(p, 'opgesteldOp', '2026-12-18')
    expect(p.kop.opgesteldOp).toBe('2026-12-18')
    expect(setKopDatum(p, 'opgesteldOp', '18/12/2026')).toBe(p)
    expect(setKopDatum(p, 'opgesteldOp', '').kop.opgesteldOp).toBeNull()
    expect(isValidPayloadV1(p)).toBe(true)
  })

  it('de evaluatiedatum is voorbij als ze voor vandaag ligt', () => {
    expect(evaluatieVoorbij('2026-12-17', '2026-12-18')).toBe(true)
    expect(evaluatieVoorbij('2026-12-18', '2026-12-18')).toBe(false)
    expect(evaluatieVoorbij(null, '2026-12-18')).toBe(false)
  })
})

describe('items', () => {
  it('hoogstens 20 per lijst', () => {
    let p = plan()
    for (let i = 0; i < 25; i++) p = addItem(p, F, 'doen', uuid(100 + i))
    expect(p.fasen[0]!.doen).toHaveLength(EDITOR_LIMITS.itemsPerLijst)
  })

  it('verplaatsen met omhoog en omlaag, niet voorbij de randen', () => {
    let p = plan()
    for (let i = 0; i < 3; i++) p = addItem(p, F, 'signalen', uuid(100 + i))
    const ids = (x: SignaleringsplanPayload) => x.fasen[0]!.signalen.map((i) => i.id)
    expect(ids(moveItem(p, F, 'signalen', uuid(100), 1))).toEqual([uuid(101), uuid(100), uuid(102)])
    expect(ids(moveItem(p, F, 'signalen', uuid(102), -1))).toEqual([uuid(100), uuid(102), uuid(101)])
    expect(moveItem(p, F, 'signalen', uuid(100), -1)).toBe(p)
    expect(moveItem(p, F, 'signalen', uuid(102), 1)).toBe(p)
  })

  it('een item dat te lang wordt, wordt geweigerd en nooit afgekapt', () => {
    const p = addItem(plan(), F, 'doen', uuid(100))
    const ok = `<p>${'a'.repeat(300)}</p>`
    expect(itemPast(ok)).toBe(true)
    expect(setItemHtml(p, F, 'doen', uuid(100), ok).fasen[0]!.doen[0]!.html).toBe(ok)
    expect(setItemHtml(p, F, 'doen', uuid(100), `<p>${'a'.repeat(301)}</p>`)).toBe(p)
    // Weinig zichtbare tekens maar meer dan 600 tekens HTML.
    expect(setItemHtml(p, F, 'doen', uuid(100), `<p>${'<strong>a</strong>'.repeat(40)}</p>`)).toBe(p)
  })

  it('een item boven de limiet (extern bestand) mag korter worden maar niet langer', () => {
    const lang = `<p>${'a'.repeat(320)}</p>`
    const p0 = addItem(plan(), F, 'doen', uuid(100))
    const p = { ...p0, fasen: p0.fasen.map((f) => (f.id === F ? { ...f, doen: f.doen.map((i) => ({ ...i, html: lang })) } : f)) }
    const korter = `<p>${'a'.repeat(310)}</p>`
    expect(setItemHtml(p, F, 'doen', uuid(100), korter).fasen[0]!.doen[0]!.html).toBe(korter)
    expect(setItemHtml(p, F, 'doen', uuid(100), `<p>${'a'.repeat(321)}</p>`)).toBe(p)
  })

  it('verwijderen haalt alleen dat item weg', () => {
    let p = plan()
    for (let i = 0; i < 2; i++) p = addItem(p, F, 'triggers', uuid(100 + i))
    expect(removeItem(p, F, 'triggers', uuid(100)).fasen[0]!.triggers.map((i) => i.id)).toEqual([uuid(101)])
  })
})

describe('contactpersonen (#181)', () => {
  it('valideert telefoonnummers volgens het schema', () => {
    for (const ok of ['', '+32 470 12 34 56', '(09) 123.45.67', '02/123-45-67']) expect(telefoonFout(ok)).toBeNull()
    for (const slecht of ['abc', 'tel:123', '+ - ', '1'.repeat(31), '12<3']) expect(telefoonFout(slecht)).toBe('ongeldig')
  })
  it('voegt toe, verplaatst, verwijdert en zet terug op dezelfde plaats', () => {
    let p = addContact(addContact(addContact(plan(), 'a'), 'b'), 'c')
    expect(p.contacten.map((c) => c.id)).toEqual(['a', 'b', 'c'])
    p = moveContact(p, 'c', -1)
    expect(p.contacten.map((c) => c.id)).toEqual(['a', 'c', 'b'])
    expect(moveContact(p, 'a', -1)).toBe(p)
    const weg = p.contacten[1]!
    p = removeContact(p, 'c')
    p = restoreContact(p, weg, 1)
    expect(p.contacten.map((c) => c.id)).toEqual(['a', 'c', 'b'])
  })
  it('weigert een ongeldig nummer en een 21e contactpersoon', () => {
    const p = addContact(plan(), 'a')
    expect(setContactTelefoon(p, 'a', 'abc')).toBe(p)
    expect(setContactTelefoon(p, 'a', '012 34').contacten[0]!.telefoon).toBe('012 34')
    let vol = plan()
    for (let i = 0; i < 25; i++) vol = addContact(vol, `c${i}`)
    expect(vol.contacten).toHaveLength(20)
  })
  it('zet een fase aan en uit', () => {
    const p = addContact(plan(), 'a')
    const aan = setContactFase(p, 'a', 'f1', true)
    expect(aan.contacten[0]!.faseIds).toEqual(['f1'])
    expect(setContactFase(aan, 'a', 'f1', false).contacten[0]!.faseIds).toEqual([])
  })
})

describe('slepen en verplaatsen naar een cel (#222)', () => {
  const G = uuid(10)
  const O = uuid(11)
  const met = () => {
    let p = plan()
    for (let i = 0; i < 3; i++) p = addItem(p, G, 'signalen', uuid(100 + i))
    p = addItem(p, O, 'doen', uuid(200))
    return p
  }
  const ids = (p: SignaleringsplanPayload, fase: number, lijst: 'signalen' | 'doen') => p.fasen[fase]![lijst].map((i) => i.id)

  it('naar een andere cel, op een plek, zonder inhoud te verliezen', () => {
    const p = met()
    const n = moveItemNaar(p, uuid(101), O, 'doen', 0)
    expect(ids(n, 0, 'signalen')).toEqual([uuid(100), uuid(102)])
    expect(ids(n, 1, 'doen')).toEqual([uuid(101), uuid(200)])
    expect(isValidPayloadV1(n)).toBe(true)
  })

  it('binnen dezelfde lijst herordenen; dezelfde plek verandert niets', () => {
    const p = met()
    expect(ids(moveItemNaar(p, uuid(100), G, 'signalen', 2), 0, 'signalen')).toEqual([uuid(101), uuid(102), uuid(100)])
    expect(moveItemNaar(p, uuid(100), G, 'signalen', 0)).toBe(p)
    expect(moveItemNaar(p, uuid(100), G, 'signalen', 99)).not.toBe(p)
  })

  it('weigert een volle doellijst en onbekende ids', () => {
    let p = met()
    for (let i = 0; i < EDITOR_LIMITS.itemsPerLijst; i++) p = addItem(p, O, 'signalen', uuid(300 + i))
    expect(moveItemNaar(p, uuid(100), O, 'signalen', 0)).toBe(p)
    // Herordenen in een volle lijst mag wel.
    expect(moveItemNaar(p, uuid(300), O, 'signalen', 5)).not.toBe(p)
    expect(moveItemNaar(p, uuid(999), O, 'doen', 0)).toBe(p)
    expect(moveItemNaar(p, uuid(100), uuid(998), 'doen', 0)).toBe(p)
  })

  it('een fase naar een plek slepen', () => {
    const p = plan()
    expect(moveFaseNaar(p, uuid(12), 0).fasen.map((f) => f.id)).toEqual([uuid(12), uuid(10), uuid(11)])
    expect(moveFaseNaar(p, uuid(10), 99).fasen.map((f) => f.id)).toEqual([uuid(11), uuid(12), uuid(10)])
    expect(moveFaseNaar(p, uuid(10), 0)).toBe(p)
    expect(moveFaseNaar(p, uuid(999), 0)).toBe(p)
  })
})

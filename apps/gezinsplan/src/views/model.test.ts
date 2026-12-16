import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyPlan, examplePlan, newAspect } from '../model'
import { voorbeeldPlan } from '../voorbeeld'
import { t } from '../i18n'
import type { FamilyPlan, LifeAspect } from '../types'
import { blockLabel, deriveTable, deriveViewModel, labelKey } from './model'

// #157, spec docs/specs/weergaven.md §13.1. Alle plannen zijn verzonnen.

const plan = (aspects: LifeAspect[]): FamilyPlan => {
  const p = emptyPlan()
  p.aspects = aspects
  return p
}
const aspect = (title: string, details: string[]) => newAspect(title, '#112233', details)
const table = (p: FamilyPlan) => deriveTable(deriveViewModel(p))
const labels = (p: FamilyPlan) => table(p).columns.map((c) => c.label)
const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    Object.values(o).forEach(deepFreeze)
  }
  return o
}

afterEach(() => vi.restoreAllMocks())

describe('blockLabel', () => {
  it('1: dubbelpunt in het vet', () => {
    expect(blockLabel('<p><strong>Situatie:</strong> tekst</p>')).toEqual({ label: 'Situatie', key: 'situatie', html: '<p>tekst</p>' })
  })
  it('2: dubbelpunt na het vet', () => {
    const r = blockLabel('<strong>Doel</strong>: tekst')
    expect(r.label).toBe('Doel')
    expect(r.html).toBe('tekst')
  })
  it('3: b telt als vet', () => {
    expect(blockLabel('<b>Acties:</b> x').label).toBe('Acties')
  })
  it('4: geen label', () => {
    for (const h of [
      '<p>Eerst tekst <strong>Doel:</strong></p>',
      '<strong>Belangrijk</strong> tekst',
      '<em>Doel:</em> x',
      '<ul><li>Doel:</li></ul>',
      '<img src="data:image/png;base64,AAAA">',
      '<h2>Doel:</h2>',
      '<strong>:</strong> x',
      '<strong></strong> x',
    ]) {
      const r = blockLabel(h)
      expect(r.label, h).toBeNull()
      expect(r.key).toBeNull()
    }
    expect(blockLabel('<em>Doel:</em> x').html).toBe('<em>Doel:</em> x')
  })
  it('5: grens van 60 tekens', () => {
    expect(blockLabel(`<strong>${'a'.repeat(60)}:</strong> x`).label).toBe('a'.repeat(60))
    expect(blockLabel(`<strong>${'a'.repeat(61)}:</strong> x`).label).toBeNull()
  })
  it('behoudt lijsten en tabellen in de rest', () => {
    expect(blockLabel('<strong>Plan:</strong><ul><li>a</li></ul>').html).toBe('<ul><li>a</li></ul>')
  })
})

describe('labelKey', () => {
  it('6: vergelijkt zonder hoofdletters, spaties en dubbelpunt', () => {
    expect(['Doel:', ' doel :', 'DOEL', 'Doel :', 'Do  el', 'Do el'].map(labelKey)).toEqual(['doel', 'doel', 'doel', 'doel', 'do el', 'do el'])
    expect(labelKey('Doelen')).not.toBe(labelKey('Doel'))
    expect(labelKey('Résumé')).not.toBe(labelKey('Resume'))
    expect(labelKey('Résumé')).toBe(labelKey('Résumé'))
  })
})

describe('deriveTable', () => {
  it('7: de kop volgt het eerste voorkomen', () => {
    const p = plan([aspect('A', ['<strong>Doel:</strong> a']), aspect('B', ['<strong>DOEL:</strong> b'])])
    expect(labels(p)).toEqual(['Doel'])
  })
  it('8: kolomvolgorde is die van eerste voorkomen', () => {
    const p = plan([
      aspect('A', ['<strong>Situatie:</strong> a', '<strong>Acties:</strong> a']),
      aspect('B', ['<strong>Doel:</strong> b', '<strong>Situatie:</strong> b']),
    ])
    expect(labels(p)).toEqual(['Situatie', 'Acties', 'Doel'])
  })
  it('9: subonderdelen in de volgorde', () => {
    const a = aspect('A', ['<strong>Z:</strong> 1'])
    a.subAspects = [aspect('A1', ['<strong>X:</strong> 1'])]
    const b = aspect('B', ['<strong>Y:</strong> 1'])
    const tb = table(plan([a, b]))
    expect(tb.columns.map((c) => c.label)).toEqual(['Z', 'X', 'Y'])
    expect(tb.rows.map((r) => r.node.title)).toEqual(['A', 'A1', 'B'])
    expect(tb.rows.map((r) => r.parentId)).toEqual([null, a.id, null])
  })
  it('10: lege cel', () => {
    const tb = table(plan([aspect('A', ['<strong>Acties:</strong> a']), aspect('B', ['<strong>Doel:</strong> b'])]))
    const i = tb.columns.findIndex((c) => c.key === 'acties')
    expect(tb.rows[1].cells[i]).toEqual([])
    expect(tb.rows[0].cells[i]).toHaveLength(1)
  })
  it('11: twee blokken met hetzelfde label in een cel', () => {
    const tb = table(plan([aspect('A', ['<strong>Doel:</strong> een', '<strong>doel:</strong> twee'])]))
    expect(tb.columns).toHaveLength(1)
    expect(tb.rows[0].cells[0].map((b) => b.html)).toEqual(['een', 'twee'])
  })
  it('12: blokken zonder label gaan naar other', () => {
    const tb = table(plan([aspect('A', ['gewone tekst', '<strong>Doel:</strong> d'])]))
    expect(tb.hasOther).toBe(true)
    expect(tb.columns.map((c) => c.label)).toEqual(['Doel'])
    expect(tb.rows[0].other.map((b) => b.html)).toEqual(['gewone tekst'])
    expect(table(plan([aspect('A', ['<strong>Doel:</strong> d'])])).hasOther).toBe(false)
  })
  it('13: kolommen (DetailSection) als eigen blok', () => {
    const a = aspect('A', ['<strong>Welzijn:</strong> w', '<strong>Acties:</strong> x'])
    a.details[0].sections = [
      { id: 's1', title: 'CAW', content: '<p>c</p>' },
      { id: 's2', title: '', content: '<p>zonder titel</p>' },
      { id: 's3', title: '', content: '' },
      { id: 's4', title: 'Doel:', content: '<p>d</p>' },
    ]
    const m = deriveViewModel(plan([a]))
    expect(m.nodes[0].blocks.map((b) => b.label)).toEqual(['Welzijn', 'CAW', null, 'Doel', 'Acties'])
    expect(m.nodes[0].blocks[3].key).toBe('doel')
    expect(deriveTable(m).rows[0].other.map((b) => b.id)).toEqual(['s2'])
  })
  it('14: lege blokken', () => {
    const a = aspect('A', ['', '<strong>Doel:</strong>'])
    a.details[0].sections = [{ id: 's', title: 'Kol', content: '<p>k</p>' }]
    const tb = table(plan([a]))
    expect(tb.columns.map((c) => c.label)).toEqual(['Kol', 'Doel'])
    expect(tb.rows[0].cells[1]).toHaveLength(1)
    expect(tb.rows[0].cells[1][0].html).toBe('')
  })
  it('23: leeg plan', () => {
    const tb = table(plan([]))
    expect(deriveViewModel(plan([])).nodes).toEqual([])
    expect(tb).toEqual({ columns: [], hasOther: false, rows: [] })
  })
})

describe('doel', () => {
  const goal = (details: string[], sections?: { title: string; content: string }[]) => {
    const a = aspect('A', details)
    if (sections) a.details[0].sections = sections.map((s, i) => ({ id: `s${i}`, ...s }))
    return deriveViewModel(plan([a])).nodes[0].goal
  }
  it('15: blok Doel', () => {
    expect(goal(['<strong>Doel:</strong> <em>rust</em> thuis'])).toEqual({ html: '<em>rust</em> thuis', text: 'rust thuis' })
  })
  it('16: blok Doelen', () => {
    expect(goal(['<strong>Doelen:</strong> a en b'])?.text).toBe('a en b')
  })
  it('17: bij beide het eerste', () => {
    expect(goal(['<strong>Doelen:</strong> eerste', '<strong>Doel:</strong> tweede'])?.text).toBe('eerste')
  })
  it('18: doel als kolom', () => {
    expect(goal(['<strong>Situatie:</strong> s'], [{ title: 'Doel', content: '<p>kol</p>' }])?.text).toBe('kol')
  })
  it('19: geen doel', () => {
    expect(goal(['<strong>Situatie:</strong> s', '<strong>Acties:</strong> a'])).toBeNull()
    expect(goal([])).toBeNull()
    // Spec §5.1: een doelblok met alleen een afbeelding of tabel geeft geen doel.
    expect(goal(['<strong>Doel:</strong> <img src="data:image/png;base64,iVBORw0KGgo=" alt="">'])).toBeNull()
    expect(goal(['<strong>Doel:</strong> <table><tbody><tr><td></td></tr></tbody></table>'])).toBeNull()
    expect(goal(['<strong>Doel:</strong>'])).toBeNull()
  })
  it('20: doel van een subonderdeel telt niet voor het onderdeel', () => {
    const a = aspect('A', ['<strong>Situatie:</strong> s'])
    a.subAspects = [aspect('S', ['<strong>Doel:</strong> d'])]
    const n = deriveViewModel(plan([a])).nodes[0]
    expect(n.goal).toBeNull()
    expect(n.children[0].goal?.text).toBe('d')
  })
  it('doel tekst laat afbeeldingen en tabellen weg', () => {
    expect(goal(['<strong>Doel:</strong> tekst<table><tr><td>cel</td></tr></table>'])?.text).toBe('tekst')
  })
})

describe('deriveViewModel', () => {
  it('21: genegeerde velden', () => {
    const mk = (extra: Partial<LifeAspect>, row: boolean) => {
      const a = { ...aspect('A', ['<strong>Doel:</strong> d']), id: 'a', ...extra }
      a.details[0].id = 'd'
      a.details[0].startNewRow = row
      return plan([a])
    }
    expect(deriveViewModel(mk({}, true))).toEqual(deriveViewModel(mk({ x: 5, y: 9, width: 3, height: 4 }, false)))
  })
  it('22: diepere niveaus staan niet in het model', () => {
    const a = aspect('A', [])
    const s = aspect('S', [])
    s.subAspects = [aspect('SS', [])]
    a.subAspects = [s]
    const n = deriveViewModel(plan([a])).nodes[0]
    expect(n.children).toHaveLength(1)
    expect(n.children[0].depth).toBe(1)
    expect(n.children[0].children).toEqual([])
  })
  it('24: foto', () => {
    const p = plan([])
    p.familyMember.name = '  Sam '
    p.familyMember.photo = 'data:image/png;base64,AAAA'
    expect(deriveViewModel(p).person).toEqual({ name: 'Sam', photo: 'data:image/png;base64,AAAA' })
    for (const bad of ['https://voorbeeld.example/a.png', 'data:image/svg+xml,<svg/>']) {
      p.familyMember.photo = bad
      expect(deriveViewModel(p).person.photo).toBeNull()
    }
  })
})

describe('voorbeeldplannen', () => {
  it('25: examplePlan() geeft de kolommen en doelen van de spec', () => {
    const m = deriveViewModel(examplePlan())
    const tb = deriveTable(m)
    expect(tb.columns.map((c) => c.label)).toEqual([
      'Situatie', 'Sterke punten', 'Uitdagingen', 'Sterke vakken', 'Moeilijke vakken', 'Weekrooster',
      'Gezin', 'Vrienden', 'Contact', 'Contactkaart ouders', 'Gezondheid', 'Slaap & voeding', 'Welzijn',
      'CAW', "Hobby's", 'Interesses', 'Doelen', 'Volgende stap', 'Begeleiding',
    ])
    expect(tb.hasOther).toBe(false)
    expect(tb.rows.map((r) => r.node.title)).toEqual([
      'School / Werk', 'Vakken', 'Gezin & Vrienden', 'Gezondheid & Welzijn', "Hobby's & Toekomst", 'Toekomstplannen',
    ])
    // Elke rij vult precies de cellen van haar eigen labels.
    for (const r of tb.rows) {
      const filled = r.cells.map((c, i) => (c.length ? tb.columns[i].label : null)).filter(Boolean)
      expect(filled).toEqual(r.node.blocks.map((b) => b.label))
    }
    const goals = tb.rows.map((r) => r.node.goal?.text ?? null)
    expect(goals).toEqual([null, null, null, null, 'HBO-IT opleiding, werken als IT-specialist', null])
  })
  it('26: voorbeeldPlan() geeft Situatie, Doel, Acties en het i18n-doel', () => {
    const p = voorbeeldPlan()
    const tb = table(p)
    expect(tb.columns.map((c) => c.label)).toEqual(['Situatie', 'Doel', 'Acties'])
    expect(tb.hasOther).toBe(false)
    expect(tb.rows[0].node.goal?.text).toBe(t('voorbeeld.thuis.doel'))
    expect(tb.rows.every((r) => r.node.goal !== null)).toBe(true)
  })
  it('27: willekeurige labels', () => {
    const p = plan([
      aspect('A', ['<strong>Wat loopt goed:</strong> a', '<strong>Zorgen:</strong> b']),
      aspect('B', ['<strong>Afspraak met school:</strong> c']),
    ])
    const m = deriveViewModel(p)
    expect(deriveTable(m).columns.map((c) => c.label)).toEqual(['Wat loopt goed', 'Zorgen', 'Afspraak met school'])
    expect(m.nodes.every((n) => n.goal === null)).toBe(true)
  })
})

describe('veiligheid', () => {
  it('28: kwaadaardige HTML in een label blijft platte tekst en laadt niets', () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const fired = vi.fn()
    window.addEventListener('error', fired, true)
    const before = document.querySelectorAll('img').length
    const r1 = blockLabel('<strong>&lt;img src=x onerror=alert(1)&gt;:</strong> x')
    expect(r1.label).toBe('<img src=x onerror=alert(1)>')
    const r2 = blockLabel('<strong><img src=x onerror=alert(1)>Doel:</strong> x')
    expect(r2.label).toBe('Doel')
    expect(r2.html).not.toContain('onerror')
    const m = deriveViewModel(plan([aspect('A', ['<strong>&lt;img src=x onerror=alert(1)&gt;:</strong> x', '<p onclick="alert(1)"><img src=x onerror=alert(1)></p>'])]))
    deriveTable(m)
    expect(m.nodes[0].blocks.every((b) => !b.html.includes('onerror'))).toBe(true)
    expect(alert).not.toHaveBeenCalled()
    expect(fired).not.toHaveBeenCalled()
    expect(document.querySelectorAll('img').length).toBe(before)
    window.removeEventListener('error', fired, true)
  })
  it('29: de invoer blijft ongewijzigd', () => {
    const p = examplePlan()
    p.familyMember.photo = 'data:image/png;base64,AAAA'
    const copy = structuredClone(p)
    deepFreeze(p)
    expect(() => deriveTable(deriveViewModel(p))).not.toThrow()
    expect(p).toEqual(copy)
  })
  it('30: geen logs', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}))
    deriveTable(deriveViewModel(examplePlan()))
    deriveTable(deriveViewModel(voorbeeldPlan()))
    blockLabel('<strong>&lt;img src=x onerror=alert(1)&gt;:</strong> x')
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })
  it('31: groot plan blijft lineair', () => {
    const aspects = Array.from({ length: 200 }, (_, i) =>
      aspect(`O${i}`, Array.from({ length: 10 }, (_, j) => `<strong>L${i}-${j}:</strong> tekst`)),
    )
    const start = performance.now()
    const tb = table(plan(aspects))
    expect(tb.columns).toHaveLength(2000)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})

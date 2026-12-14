import { describe, expect, it } from 'vitest'
import { encodeGpl, normalizePlan, parseGpl, qrImage } from './model'
import type { FamilyPlan } from './types'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

const XSS = '<p>ok</p><img src=x onerror="window.__pwned=1"><a href="javascript:alert(1)">klik</a><img src="https://evil.example/t.png">'

const hostilePlan = () => ({
  id: 'p1',
  familyMember: { id: 'm', name: 'Sam', photo: 'https://evil.example/foto.png' },
  aspects: [
    {
      id: 'a1',
      title: 'School',
      color: 'url(https://evil.example/c)',
      details: [
        { id: 'd1', content: XSS, sections: [{ id: 's1', title: 'Kolom', content: XSS }] },
        XSS, // old string-style detail
      ],
      subAspects: [{ id: 'a2', title: 'Vakken', color: '#FF8C8C', details: [{ id: 'd2', content: XSS }] }],
    },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

const allHtml = (plan: FamilyPlan) =>
  plan.aspects
    .flatMap((a) => [a, ...(a.subAspects ?? [])])
    .flatMap((a) => a.details.flatMap((d) => [d.content, ...(d.sections ?? []).map((s) => s.content)]))

const expectClean = (plan: FamilyPlan) => {
  const html = allHtml(plan)
  expect(html.length).toBe(4)
  for (const h of html) {
    expect(h).toContain('<p>ok</p>')
    expect(h).not.toMatch(/onerror/i)
    expect(h).not.toMatch(/javascript:/i)
    expect(h).not.toMatch(/evil\.example/)
    expect(h).not.toMatch(/<img/i)
  }
}

describe('normalizePlan sanitizes all rich text', () => {
  it('cleans details, sections, sub-aspects and old string details', () => {
    expectClean(normalizePlan(hostilePlan() as unknown as FamilyPlan))
  })

  it('drops an external photo and a colour that is not a hex code', () => {
    const plan = normalizePlan(hostilePlan() as unknown as FamilyPlan)
    expect(plan.familyMember.photo).toBeUndefined()
    expect(plan.aspects[0].color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(plan.aspects[0].subAspects?.[0].color).toBe('#FF8C8C')
  })

  it('keeps an embedded photo', () => {
    const raw = { ...hostilePlan(), familyMember: { id: 'm', name: 'Sam', photo: PNG } }
    expect(normalizePlan(raw as unknown as FamilyPlan).familyMember.photo).toBe(PNG)
  })

  it('survives non-string content and missing arrays', () => {
    const raw = {
      id: 'p',
      familyMember: { id: 'm', name: 'x' },
      aspects: [{ id: 'a', title: 'T', color: '#000000', details: [{ id: 'd', content: { evil: true } }] }, { id: 'b', title: 'U', color: '#000000' }],
    }
    const plan = normalizePlan(raw as unknown as FamilyPlan)
    expect(plan.aspects[0].details[0].content).toBe('')
    expect(plan.aspects[1].details).toEqual([])
  })
})

describe('.gpl import end to end', () => {
  it('a hostile .gpl file comes out sanitized', () => {
    const file = encodeGpl(hostilePlan() as unknown as FamilyPlan)
    const plan = parseGpl(`  ${file}\n`)
    expectClean(plan)
    expect(plan.familyMember.name).toBe('Sam')
  })

  it('round-trips a normal plan', () => {
    const original = normalizePlan({
      id: 'p',
      familyMember: { id: 'm', name: 'Zoë' },
      aspects: [{ id: 'a', title: 'Gezin', color: '#4ECDC4', details: [{ id: 'd', content: `<p>Één <strong>twee</strong></p><img src="${PNG}" alt="x">` }] }],
      createdAt: new Date(0),
      updatedAt: new Date(0),
    })
    expect(parseGpl(encodeGpl(original))).toEqual(original)
  })

  it('rejects input that is not a .gpl file', () => {
    expect(() => parseGpl('dit is geen base64!')).toThrow()
    expect(() => parseGpl(btoa('null'))).toThrow()
    expect(() => parseGpl(btoa('[1,2]'))).toThrow()
  })
})

describe('qrImage', () => {
  it('escapes the text in the alt attribute', () => {
    const html = qrImage('"><img src=x onerror=alert(1)>')
    const div = document.createElement('div')
    div.innerHTML = html
    expect(div.querySelectorAll('img').length).toBe(1)
    expect(div.querySelector('[onerror]')).toBeNull()
    expect(div.querySelector('img')?.getAttribute('alt')).toBe('QR-code: "><img src=x onerror=alert(1)>')
  })
})

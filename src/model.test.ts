import { describe, expect, it, vi } from 'vitest'
import { encodeGpl, normalizePlan, normalizePlanReport, parseGpl, parseGplReport, qrImage, shrinkPlanImages } from './model'
import type { ImageCodec } from './imageUpload'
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

describe('#4: een plan bevat na opslaan geen externe afbeeldingen', () => {
  const external = () => ({
    id: 'p',
    familyMember: { id: 'm', name: 'Sam', photo: 'https://tracker.example/foto.jpg' },
    aspects: [
      {
        id: 'a',
        title: 'School',
        color: '#4ECDC4',
        details: [
          {
            id: 'd',
            content: `<p>x</p><img src="https://tracker.example/1.png"><img src="//tracker.example/2.png"><img src="${PNG}" srcset="http://tracker.example/3.png 2x">`,
            sections: [{ id: 's', title: 'K', content: '<img src="http://tracker.example/4.png">' }],
          },
          '<img src="https://tracker.example/5.png">',
        ],
        subAspects: [{ id: 'b', title: 'Sub', color: '#4ECDC4', details: [{ id: 'e', content: '<img src="https://tracker.example/6.png">' }] }],
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })

  const expectNoExternal = (json: string) => {
    expect(json).not.toMatch(/tracker\.example/)
    expect(json).not.toMatch(/src=\\?"(?:https?:)?\/\//i)
    expect(json).not.toMatch(/srcset/i)
  }

  it('normalizePlanReport verwijdert ze en telt ze (inhoud, kolommen, sub-domeinen en foto)', () => {
    const { plan, removedImages } = normalizePlanReport(external() as unknown as FamilyPlan)
    expectNoExternal(JSON.stringify(plan))
    // 1, 2 (detail) + 4 (kolom) + 5 (oude string) + 6 (sub-domein) + foto = 6; de data-URL blijft.
    expect(removedImages).toBe(6)
    expect(plan.aspects[0].details[0].content).toContain(PNG)
    expect(plan.familyMember.photo).toBeUndefined()
  })

  it('normalizePlan geeft hetzelfde plan als normalizePlanReport', () => {
    const raw = external() as unknown as FamilyPlan
    // Oude string-details krijgen een nieuw id, dus ids buiten beschouwing laten.
    const withoutIds = (p: FamilyPlan) => JSON.stringify(p).replace(/"id":"[^"]*"/g, '')
    expect(withoutIds(normalizePlan(raw))).toBe(withoutIds(normalizePlanReport(raw).plan))
  })

  it('telt een lege of ontbrekende foto niet als verwijderd', () => {
    const raw = { ...external(), familyMember: { id: 'm', name: 'x', photo: '' }, aspects: [] }
    expect(normalizePlanReport(raw as unknown as FamilyPlan).removedImages).toBe(0)
    const raw2 = { ...raw, familyMember: { id: 'm', name: 'x' } }
    expect(normalizePlanReport(raw2 as unknown as FamilyPlan).removedImages).toBe(0)
  })

  it('parseGplReport meldt hoeveel afbeeldingen verwijderd werden bij het openen', () => {
    const file = btoa(unescape(encodeURIComponent(JSON.stringify(external()))))
    const { plan, removedImages } = parseGplReport(file)
    expect(removedImages).toBe(6)
    expectNoExternal(JSON.stringify(plan))
  })

  it('encodeGpl schrijft nooit een externe afbeelding weg, ook niet als de state er toch een bevat', () => {
    // Simuleert een codepad dat normalizePlan omzeilt: de sink zelf moet veilig zijn.
    const file = encodeGpl(external() as unknown as FamilyPlan)
    const json = decodeURIComponent(escape(atob(file)))
    expectNoExternal(json)
    expect(json).toContain(PNG)
  })
})

describe('shrinkPlanImages: geïmporteerde afbeeldingen tot 1600 px (#4, ADR-0003 punt 6)', () => {
  const SMALL = 'data:image/jpeg;base64,/9j/c21hbGw='
  const BIG = 'data:image/png;base64,QklHQklH'
  const BIG2 = 'data:image/png;base64,QklHMg=='

  // Nep-codec: jsdom kan niet decoderen. Bestanden met "BIG" in de inhoud zijn 3200x800.
  const codec = (): ImageCodec => ({
    decode: vi.fn(async (f: File) => {
      const big = (await f.text()).startsWith('BIG')
      return { width: big ? 3200 : 100, height: big ? 800 : 100, source: {} as CanvasImageSource, release: () => {} }
    }),
    readOriginal: vi.fn(async () => 'niet gebruikt'),
    encode: vi.fn(async () => SMALL),
  })

  const plan = (): FamilyPlan =>
    normalizePlan({
      id: 'p',
      familyMember: { id: 'm', name: 'Sam', photo: BIG },
      aspects: [
        {
          id: 'a',
          title: 'T',
          color: '#4ECDC4',
          details: [
            { id: 'd', content: `<p>tekst</p><img src="${BIG}" alt="a"><img src="${PNG}">`, sections: [{ id: 's', title: 'K', content: `<img src="${BIG2}">` }] },
          ],
          subAspects: [{ id: 'b', title: 'S', color: '#4ECDC4', details: [{ id: 'e', content: `<img src="${BIG}">` }] }],
        },
      ],
      createdAt: new Date(0),
      updatedAt: new Date(0),
    })

  it('verkleint afbeeldingen in inhoud, kolommen, sub-domeinen en de foto', async () => {
    const original = plan()
    const out = await shrinkPlanImages(original, codec())
    const json = JSON.stringify(out)
    expect(json).not.toContain(BIG)
    expect(json).not.toContain(BIG2)
    expect(out.familyMember.photo).toBe(SMALL)
    expect(out.aspects[0].details[0].content).toContain(SMALL)
    expect(out.aspects[0].details[0].content).toContain('alt="a"')
    expect(out.aspects[0].details[0].content).toContain('<p>tekst</p>')
    expect(out.aspects[0].details[0].sections?.[0].content).toContain(SMALL)
    expect(out.aspects[0].subAspects?.[0].details[0].content).toContain(SMALL)
    // Het origineel blijft onaangeroerd (de store werkt met onveranderlijke state).
    expect(original.familyMember.photo).toBe(BIG)
  })

  it('laat kleine afbeeldingen exact staan', async () => {
    const out = await shrinkPlanImages(plan(), codec())
    expect(out.aspects[0].details[0].content).toContain(PNG)
  })

  it('decodeert elke unieke afbeelding maar één keer', async () => {
    const c = codec()
    await shrinkPlanImages(plan(), c)
    // BIG (2x in inhoud + foto), BIG2, PNG = 3 unieke bronnen.
    expect(c.decode).toHaveBeenCalledTimes(3)
  })

  it('houdt het origineel als verkleinen mislukt, in plaats van de afbeelding te verliezen', async () => {
    const c = { ...codec(), decode: vi.fn(async () => { throw new Error('kan niet') }) }
    const out = await shrinkPlanImages(plan(), c)
    expect(out.familyMember.photo).toBe(BIG)
    expect(out.aspects[0].details[0].content).toContain(BIG)
  })

  it('haalt nooit iets op en laat geen externe afbeelding binnen', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response())
    const raw = plan()
    raw.aspects[0].details[0].content += '<img src="https://tracker.example/p.png">'
    const out = await shrinkPlanImages(raw, codec())
    expect(JSON.stringify(out)).not.toContain('tracker.example')
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})

import { describe, expect, it } from 'vitest'
import indexHtml from '../index.html?raw'

// Bewaakt #4 / ADR-0001: ook als een externe afbeelding langs de sanitizer zou glippen,
// laat de browser ze niet laden. Alleen eigen bestanden, data:- en blob:-URL's.
describe('Content-Security-Policy voor afbeeldingen', () => {
  const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
  const meta = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')

  it('staat als meta-tag in index.html', () => {
    expect(meta).not.toBeNull()
  })

  it("laat alleen 'self', data: en blob: toe voor afbeeldingen", () => {
    const policy = meta?.getAttribute('content') ?? ''
    const imgSrc = policy.split(';').map((p) => p.trim()).find((p) => p.startsWith('img-src'))
    expect(imgSrc?.split(/\s+/).sort()).toEqual(["'self'", 'blob:', 'data:', 'img-src'].sort())
  })

  it('staat vóór elk script, zodat de policy geldt voor alles wat daarna laadt', () => {
    const order = [...doc.querySelectorAll('meta[http-equiv], script')].map((el) => el.tagName)
    expect(order[0]).toBe('META')
  })
})

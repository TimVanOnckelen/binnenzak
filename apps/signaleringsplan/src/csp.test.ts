import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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

// #182: de afdruk gebruikt een constructed stylesheet voor papier en lettergrootte, geen inline stijl.
describe('geen inline stijl bij de afdruk (#182, ADR-0001)', () => {
  const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
  // De echte CSP staat in hosting/security-headers.json (de meta-tag in index.html is de tweede laag).
  const headers = JSON.parse(readFileSync(join(import.meta.dirname, '../../../hosting/security-headers.json'), 'utf8')) as { headers: Record<string, string> } | Record<string, string>
  const policy = ((headers as { headers?: Record<string, string> }).headers ?? (headers as Record<string, string>))['Content-Security-Policy'] ?? ''
  it("laat 'unsafe-inline' niet toe, houdt style-src op 'self' en heeft geen <style> in index.html", () => {
    expect(policy).not.toContain('unsafe-inline')
    expect(doc.querySelector('style')).toBeNull()
    const styleSrc = policy.split(';').map((p) => p.trim()).find((p) => p.startsWith('style-src'))
    expect(styleSrc?.split(/\s+/)).toEqual(['style-src', "'self'"])
  })
  it('gebruikt in de afdrukcode geen <style>-element en geen style-attribuut', () => {
    const bronnen = import.meta.glob<string>(['./afdruk/*.{ts,tsx}', '!./afdruk/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true })
    for (const [pad, code] of Object.entries(bronnen)) {
      const zonderCommentaar = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      expect(zonderCommentaar, pad).not.toMatch(/<style|style=\{|\bstyle=["']|setAttribute\(\s*['"]style|createElement\(\s*['"]style/)
    }
  })
})


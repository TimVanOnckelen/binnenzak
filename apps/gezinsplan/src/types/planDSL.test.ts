import { describe, expect, it } from 'vitest'
import { dslToPlan } from './planDSL'

describe('QR-tekst in een HTML-attribuut (#83)', () => {
  it('een aanhalingsteken breekt niet uit het alt-attribuut', () => {
    const { plan } = dslToPlan('## Domein (#FF6B6B)\n- Detail\n  [qr: x" onerror="alert(1)]')
    const html = plan.aspects.flatMap((a) => a.details.map((d) => d.content)).join('')
    expect(html).toContain('<img')
    expect(html).not.toMatch(/onerror="/)
    expect(html).toContain('&quot;')
  })
})

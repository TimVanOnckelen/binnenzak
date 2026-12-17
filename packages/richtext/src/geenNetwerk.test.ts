import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// ADR-0001: @binnenzak/richtext krijgt plan-inhoud binnen en mag die nergens heen sturen.
// Tweede vangnet naast de ESLint-regel en de privacy-guard, zoals packages/export.
const srcDir = import.meta.dirname
const bronnen = readdirSync(srcDir)
  .filter((n) => /\.tsx?$/.test(n) && !n.endsWith('.test.ts'))
  .map((n) => [n, readFileSync(join(srcDir, n), 'utf8')] as const)

describe('geen netwerkcode in packages/richtext/src', () => {
  it('leest echt de bronbestanden', () => {
    expect(bronnen.map(([n]) => n)).toEqual(expect.arrayContaining(['sanitize.ts', 'beperkt.ts', 'richTextExtensions.ts']))
  })

  it.each(bronnen)('%s bevat geen fetch, XMLHttpRequest, WebSocket, sendBeacon of EventSource', (_naam, tekst) => {
    expect(tekst).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/)
  })
})

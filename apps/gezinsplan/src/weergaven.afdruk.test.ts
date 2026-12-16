import { describe, expect, it } from 'vitest'
import css from './app.css?raw'

// #161, spec weergaven.md §9: de afdrukstijl van de nieuwe weergaven, getest op de stylesheet zelf.
const zonderCommentaar = css.replace(/\/\*[\s\S]*?\*\//g, '')

/** Splitst CSS-tekst op het hoogste niveau in { kop, inhoud }. */
const blokken = (tekst: string) => {
  const uit: { kop: string; inhoud: string }[] = []
  let diepte = 0
  let kopStart = 0
  let inhoudStart = 0
  for (let i = 0; i < tekst.length; i++) {
    if (tekst[i] === '{') {
      if (diepte === 0) inhoudStart = i + 1
      diepte++
    } else if (tekst[i] === '}') {
      diepte--
      if (diepte === 0) {
        uit.push({ kop: tekst.slice(kopStart, inhoudStart - 1).trim(), inhoud: tekst.slice(inhoudStart, i) })
        kopStart = i + 1
      }
    }
  }
  expect(diepte).toBe(0)
  return uit
}
const printRegels = blokken(zonderCommentaar)
  .filter((b) => b.kop === '@media print')
  .flatMap((b) => blokken(b.inhoud))
const regel = (zoek: string) => printRegels.filter((r) => r.kop.includes(zoek))
const heeft = (zoek: string, eigenschap: RegExp) => regel(zoek).some((r) => eigenschap.test(r.inhoud))

describe('afdrukstijl van de nieuwe weergaven', () => {
  it('verbergt de weergavekeuze, de paperbalk en andere bediening in elke weergave', () => {
    const verberg = regel('.app-weergave').filter((r) => /display:\s*none\s*!important/.test(r.inhoud))
    const kop = verberg.map((r) => r.kop).join(',')
    for (const bediening of ['.view-switch', '.preview-bar', '.editor-pane', 'button', 'select', 'input', '.wiel-knop']) expect(kop).toContain(bediening)
    // De app-schil blijft alleen zichtbaar als er een nieuwe weergave staat.
    expect(regel('.notice-main > .app:not(.app-weergave)').length).toBeGreaterThan(0)
  })

  it('herhaalt de kopregel van de tabel en houdt rijen bij elkaar', () => {
    expect(heeft('.tabel thead', /display:\s*table-header-group/)).toBe(true)
    expect(heeft('.tabel tr', /break-inside:\s*avoid/)).toBe(true)
  })

  it('geeft alleen met de optie een paginaeinde na elke kaart', () => {
    const eigenBlad = regel('.kaarten-eigen-blad')
    expect(eigenBlad.some((r) => /break-after:\s*page/.test(r.inhoud) && r.kop.includes('.kaart'))).toBe(true)
    // Zonder de optie (zonder deze klasse) staat er nergens een paginaeinde.
    const overal = blokken(zonderCommentaar).filter((b) => !b.kop.startsWith('@media print')).concat(printRegels).filter((r) => !r.kop.includes('.kaarten-eigen-blad'))
    expect(overal.filter((r) => /break-(after|before):\s*(page|always)/.test(r.inhoud))).toEqual([])
    expect(printRegels.some((r) => r.kop === '.kaart' && /break-inside:\s*avoid/.test(r.inhoud))).toBe(true)
  })

  it('maakt het blad licht, ook in het donkere thema', () => {
    expect(heeft('.app-weergave', /background:\s*var\(--sheet-bg\)/)).toBe(true)
    expect(heeft('.app-weergave', /color:\s*var\(--sheet-ink\)/)).toBe(true)
    expect(heeft(':root', /color-scheme:\s*light/)).toBe(true)
  })

  it('maakt het exportblad licht en onbegrensd', () => {
    const blok = blokken(zonderCommentaar).filter((b) => b.kop.includes('.weergave-exporteren'))
    expect(blok.some((b) => /background:\s*var\(--sheet-bg\)/.test(b.inhoud))).toBe(true)
    expect(blok.some((b) => /overflow:\s*visible/.test(b.inhoud))).toBe(true)
  })
})

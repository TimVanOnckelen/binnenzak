import { describe, expect, it } from 'vitest'
import { sanitizeHtml, sanitizeHtmlReport } from './sanitize'
import { ITEM_VISIBLE_LIMIT, visibleLength, visibleText } from './visibleText'

const beperkt = (html: unknown) => sanitizeHtml(html, 'beperkt')

describe('profiel beperkt: subset en attributen', () => {
  it('laat een item dat al in de subset zit ongewijzigd door', () => {
    const html = '<p>Hij is <strong>stil</strong> en <em>kijkt weg</em><br>soms</p><ul><li><p>één</p></li><li><p><strong>t</strong><em>wee</em></p></li></ul>'
    expect(beperkt(html)).toBe(html)
    expect(beperkt('<p></p>')).toBe('<p></p>')
  })

  it('haalt elk attribuut weg, ook href en src', () => {
    const out = beperkt('<p class="x" style="color:red" id="a" onclick="alert(1)" data-x="1">a <strong title="t">b</strong></p>')
    expect(out).toBe('<p>a <strong>b</strong></p>')
    expect(beperkt('<p><a href="https://x.example">link</a><img src="https://x.example/p.png"></p>')).toBe('<p>link</p>')
  })

  it('laat andere tags vallen, behoudt hun tekst en zet b en i niet om', () => {
    expect(beperkt('<p><b>vet</b> <i>schuin</i> <u>u</u> <span>s</span></p>')).toBe('<p>vet schuin u s</p>')
    expect(beperkt('<h1>Kop</h1><table><tr><td>cel</td></tr></table>')).toContain('Kop')
  })

  it('gooit de inhoud van script, style en template helemaal weg', () => {
    const out = beperkt('<p>a</p><script>alert(1)</script><style>p{}</style><template>geheim</template>')
    expect(out).toBe('<p>a</p>')
  })

  it('geeft een lege string voor niet-strings', () => {
    expect(beperkt(undefined)).toBe('')
    expect(beperkt({ toString: () => '<p>x</p>' })).toBe('')
    expect(sanitizeHtmlReport(null, 'beperkt')).toEqual({ html: '', removedImages: 0 })
  })
})

describe('profiel beperkt: structuur', () => {
  it('maakt een geneste lijst plat', () => {
    expect(beperkt('<ul><li><p>a</p><ul><li><p>b</p></li><li><p>c</p></li></ul></li></ul>')).toBe(
      '<ul><li><p>a</p><p>b</p><p>c</p></li></ul>',
    )
    expect(beperkt('<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li></ul>')).toBe('<ul><li><p>a</p><p>b</p><p>c</p></li></ul>')
  })

  it('zet losse tekst en strong/em bovenaan of in een li in een p', () => {
    expect(beperkt('los <strong>vet</strong>')).toBe('<p>los <strong>vet</strong></p>')
    expect(beperkt('<ul><li>a <em>b</em></li></ul>')).toBe('<ul><li><p>a <em>b</em></p></li></ul>')
  })

  it('zet een li buiten een ul om in een p en laat een lege ul vallen', () => {
    expect(beperkt('<li>a</li>')).toBe('<p>a</p>')
    expect(beperkt('<p>a</p><ul></ul>')).toBe('<p>a</p>')
    expect(beperkt('<ul>\n</ul>')).toBe('')
  })

  it('een li zonder inhoud krijgt een lege p', () => {
    expect(beperkt('<ul><li></li></ul>')).toBe('<ul><li><p></p></li></ul>')
  })

  it('is idempotent', () => {
    const once = beperkt('<ul><li>a<ul><li>b</li></ul></li></ul>x<li>y</li>')
    expect(beperkt(once)).toBe(once)
  })
})

describe('profiel gezinsplan blijft ongemoeid', () => {
  it('houdt koppen en links, zoals voorheen', () => {
    expect(sanitizeHtml('<h1>k</h1><a href="https://x.example">l</a>')).toContain('<h1>k</h1>')
    expect(sanitizeHtml('<h1>k</h1>', 'gezinsplan')).toBe('<h1>k</h1>')
  })
})

describe('zichtbare tekst', () => {
  it('telt alleen tekst, niet de tags, alinea- en lijstgrenzen of br', () => {
    expect(visibleText('<p>ab<br>cd</p><ul><li><p>ef</p></li></ul>')).toBe('abcdef')
    expect(visibleLength('<p><strong>abc</strong></p><p>d</p>')).toBe(4)
  })

  it('telt &amp; als één teken en een emoji als één codepunt', () => {
    expect(visibleLength('<p>a &amp; b</p>')).toBe(5)
    expect(visibleLength('<p>😀</p>')).toBe(1)
  })

  it('telt in NFC', () => {
    expect(visibleLength('<p>e\u0301</p>')).toBe(1)
  })

  it('telt niets voor ongeldige invoer en kent de limiet van 300', () => {
    expect(visibleLength(42)).toBe(0)
    expect(ITEM_VISIBLE_LIMIT).toBe(300)
    expect(visibleLength(`<p>${'a'.repeat(301)}</p>`)).toBeGreaterThan(ITEM_VISIBLE_LIMIT)
  })
})

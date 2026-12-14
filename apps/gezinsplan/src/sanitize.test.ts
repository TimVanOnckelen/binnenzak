import { afterEach, describe, expect, it } from 'vitest'
import { sanitizeHtml, sanitizeHtmlReport, isSafeImageDataUrl } from './sanitize'
import { examplePlan } from './model'

// A tiny valid 1x1 PNG, so the tests use a realistic embedded image.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

declare global {
  interface Window {
    __pwned?: number
  }
}

/** Puts sanitized output into a live DOM, the way React's dangerouslySetInnerHTML does. */
const mount = (html: string) => {
  const div = document.createElement('div')
  div.innerHTML = sanitizeHtml(html)
  document.body.appendChild(div)
  return div
}

afterEach(() => {
  document.body.innerHTML = ''
  delete window.__pwned
})

describe('sanitizeHtml: scripts and event handlers', () => {
  it('removes <img onerror> and the image itself when src is not a data-URL', () => {
    const out = sanitizeHtml('<p>a</p><img src=x onerror="window.__pwned=1">')
    expect(out).not.toMatch(/onerror/i)
    expect(out).not.toMatch(/<img/i)
    const div = mount('<img src=x onerror="window.__pwned=1">')
    expect(window.__pwned).toBeUndefined()
    expect(div.querySelectorAll('[onerror],[onload],[onclick]').length).toBe(0)
  })

  it('keeps a data-URL image but strips its event handlers', () => {
    const div = mount(`<img src="${PNG}" onerror="window.__pwned=1" onload="window.__pwned=2">`)
    expect(div.querySelector('img')?.getAttribute('src')).toBe(PNG)
    expect(div.querySelectorAll('[onerror],[onload],[onclick]').length).toBe(0)
    expect(window.__pwned).toBeUndefined()
  })

  it.each([
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href=" javascript:alert(1)">x</a>',
    '<a href="java&#x09;script:alert(1)">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  ])('removes dangerous link targets: %s', (payload) => {
    const div = mount(payload)
    const a = div.querySelector('a')
    expect(a).not.toBeNull()
    expect(a?.hasAttribute('href')).toBe(false)
    expect(div.innerHTML).not.toMatch(/javascript:|vbscript:|data:/i)
  })

  it.each([
    ['script', '<script>window.__pwned=1</script>'],
    ['iframe', '<iframe src="https://evil.example"></iframe>'],
    ['svg onload', '<svg onload="window.__pwned=1"><circle r="1"/></svg>'],
    ['math', '<math><mtext><img src=x onerror=alert(1)></mtext></math>'],
    ['style', '<style>body{background:url(https://evil.example/x)}</style>'],
    ['object', '<object data="https://evil.example/x.swf"></object>'],
    ['embed', '<embed src="https://evil.example/x.swf">'],
    ['form', '<form action="https://evil.example"><input name=a><button>go</button></form>'],
    ['link', '<link rel="stylesheet" href="https://evil.example/x.css">'],
    ['meta', '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
    ['base', '<base href="https://evil.example/">'],
  ])('removes %s', (_name, payload) => {
    const out = sanitizeHtml(payload)
    expect(out).not.toMatch(/<(script|iframe|svg|math|style|object|embed|form|input|button|link|meta|base)\b/i)
    expect(out).not.toMatch(/evil\.example/)
    expect(out).not.toMatch(/\bon[a-z]+=/i)
  })

  it('removes inline styles that could load external resources', () => {
    const out = sanitizeHtml(`<p style="background:url(https://evil.example/x)">a</p><img src="${PNG}" style="background:url(https://evil.example/x)">`)
    expect(out).not.toMatch(/style=/i)
    expect(out).not.toMatch(/evil\.example/)
  })

  it('removes event handlers on ordinary elements', () => {
    const out = sanitizeHtml('<p onclick="window.__pwned=1" onmouseover="x()">a</p>')
    expect(out).toBe('<p>a</p>')
  })

  it('keeps processing siblings after removing several images in a row', () => {
    expect(sanitizeHtml('<img src=x><img src=y onerror=alert(1)><p onclick="x()">a</p><img src=z>')).toBe('<p>a</p>')
  })

  it('validates table attributes', () => {
    const out = sanitizeHtml('<table><tbody><tr><td colspan="x" rowspan="2" colwidth="100,abc">a</td><td colwidth="100,120">b</td></tr></tbody></table>')
    expect(out).toBe('<table><tbody><tr><td rowspan="2">a</td><td colwidth="100,120">b</td></tr></tbody></table>')
  })

  it('removes data-*, class, id and aria attributes', () => {
    const out = sanitizeHtml('<p data-x="1" class="c" id="i" aria-label="z" name="n">a</p>')
    expect(out).toBe('<p>a</p>')
  })

  it('handles mXSS-style nesting without leaving executable markup', () => {
    const div = mount('<noscript><p title="</noscript><img src=x onerror=window.__pwned=1>">')
    expect(div.querySelectorAll('[onerror]').length).toBe(0)
    expect(div.querySelector('img')).toBeNull()
  })
})

describe('sanitizeHtml: external images (privacy, ADR-0001 / ADR-0003 punt 6)', () => {
  it.each([
    '<img src="https://evil.example/x.png">',
    '<img src="//evil.example/x.png">',
    '<img src="http://evil.example/x.png">',
    `<img src="${PNG}" srcset="https://evil.example/x.png 2x">`,
    '<img src="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 onload=%22alert(1)%22/>">',
    '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">',
    '<img src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">',
    '<img src="data:image/png,notbase64">',
    '<img>',
  ])('drops %s (except the data-URL part)', (payload) => {
    const out = sanitizeHtml(payload)
    expect(out).not.toMatch(/evil\.example/)
    expect(out).not.toMatch(/srcset/i)
    expect(out).not.toMatch(/svg|text\/html|notbase64/i)
    // Only a raster data-URL image may survive.
    const div = mount(payload)
    div.querySelectorAll('img').forEach((img) => expect(img.getAttribute('src')).toBe(PNG))
  })

  it('keeps raster data-URL images', () => {
    for (const type of ['png', 'jpeg', 'gif', 'webp', 'PNG']) {
      const src = PNG.replace('image/png', `image/${type}`)
      expect(sanitizeHtml(`<img src="${src}" alt="foto">`)).toBe(`<img src="${src}" alt="foto">`)
    }
  })

  it('isSafeImageDataUrl accepts only raster base64 data-URLs', () => {
    expect(isSafeImageDataUrl(PNG)).toBe(true)
    expect(isSafeImageDataUrl('https://evil.example/x.png')).toBe(false)
    expect(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(false)
    expect(isSafeImageDataUrl(undefined)).toBe(false)
    expect(isSafeImageDataUrl(42)).toBe(false)
  })
})

describe('sanitizeHtml: legitimate content stays intact', () => {
  it('returns an empty string for empty or non-string input', () => {
    expect(sanitizeHtml('')).toBe('')
    expect(sanitizeHtml(undefined)).toBe('')
    expect(sanitizeHtml(null)).toBe('')
    expect(sanitizeHtml(42)).toBe('')
    expect(sanitizeHtml({ toString: () => '<img src=x onerror=alert(1)>' })).toBe('')
  })

  it('keeps safe links and forces rel="noopener noreferrer nofollow"', () => {
    const out = sanitizeHtml('<a href="https://example.com">x</a>')
    const a = mount('<a href="https://example.com">x</a>').querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://example.com')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow')
    expect(out).toContain('href="https://example.com"')
    expect(sanitizeHtml('<a href="mailto:a@b.be" rel="opener">m</a>')).toContain('rel="noopener noreferrer nofollow"')
    expect(sanitizeHtml('<a href="tel:+3290000000">t</a>')).toContain('href="tel:+3290000000"')
  })

  it('drops relative and unknown-protocol links and non-_blank targets', () => {
    expect(sanitizeHtml('<a href="ftp://x.be">x</a>')).not.toMatch(/href/)
    expect(sanitizeHtml('<a href="/x">x</a>')).not.toMatch(/href/)
    expect(sanitizeHtml('<a href="https://x.be" target="_top">x</a>')).not.toMatch(/target/)
    expect(sanitizeHtml('<a href="https://x.be" target="_blank">x</a>')).toMatch(/target="_blank"/)
  })

  it('keeps the HTML that the tiptap editor produces, with column widths as width attributes (#2)', () => {
    // Captured from editor.getHTML() with the extensions used in RichText.tsx (richTextExtensions
    // writes widths as attributes, so this round-trips unchanged).
    const tiptap =
      '<h1>H</h1><p><strong>b</strong><em>i</em><u>u</u><s>s</s><code>c</code>' +
      '<a target="_blank" rel="noopener noreferrer nofollow" href="https://x.be">l</a><br></p>' +
      '<ul><li><p>a</p></li></ul><ol><li><p>b</p></li></ol><blockquote><p>q</p></blockquote>' +
      `<pre><code>x</code></pre><hr><img src="${PNG}" alt="a" title="t">` +
      '<table><colgroup><col><col width="100"></colgroup>' +
      '<tbody><tr><th colspan="2" rowspan="1"><p>a</p></th></tr>' +
      '<tr><td colspan="1" rowspan="1"><p>b</p></td><td colspan="1" rowspan="1" colwidth="100"><p>c</p></td></tr></tbody></table><p></p>'
    expect(sanitizeHtml(tiptap)).toBe(tiptap)
  })

  it('turns pixel widths from older tiptap output into width attributes and drops every style (#2)', () => {
    // Why: the CSP (style-src 'self') blocks style attributes, so they never applied and only
    // caused violations. A presentational width attribute is not CSS and is not blocked.
    const old =
      '<table style="min-width: 50px;"><colgroup><col style="min-width: 25px;"><col style="width: 100px;"></colgroup>' +
      '<tbody><tr><td>a</td><td colwidth="100">b</td></tr></tbody></table>'
    expect(sanitizeHtml(old)).toBe(
      '<table><colgroup><col><col width="100"></colgroup><tbody><tr><td>a</td><td colwidth="100">b</td></tr></tbody></table>',
    )
    expect(sanitizeHtml('<table style="width: 230.5px"><tbody><tr><td>a</td></tr></tbody></table>')).toMatch(/^<table width="230">/)
  })

  it('never keeps a style attribute, and only numeric widths on tables and columns', () => {
    expect(sanitizeHtml('<table style="min-width: 50px; background: url(https://evil.example)"><tbody><tr><td>a</td></tr></tbody></table>')).not.toMatch(/style|evil|width/)
    expect(sanitizeHtml('<table style="width: expression(alert(1))"><tbody><tr><td>a</td></tr></tbody></table>')).not.toMatch(/style|width/)
    expect(sanitizeHtml('<table style="width: 10px; background: red"><tbody><tr><td>a</td></tr></tbody></table>')).not.toMatch(/style|width/)
    expect(sanitizeHtml('<td style="width: 10px">a</td>')).not.toMatch(/style|width/)
    expect(sanitizeHtml('<table><colgroup><col width="50%"><col width="1e3"><col width="12"></colgroup></table>')).toBe(
      '<table><colgroup><col><col><col width="12"></colgroup></table>',
    )
    expect(sanitizeHtml(`<img src="${PNG}" width="10">`)).not.toMatch(/width/)
    // An explicit width attribute wins over the style; the style is still dropped.
    expect(sanitizeHtml('<table><colgroup><col width="40" style="width: 90px"></colgroup></table>')).toBe('<table><colgroup><col width="40"></colgroup></table>')
  })

  it('keeps the content of the example plan unchanged (tables and QR image)', () => {
    const plan = examplePlan()
    const contents = plan.aspects
      .flatMap((a) => [a, ...(a.subAspects ?? [])])
      .flatMap((a) => a.details.flatMap((d) => [d.content, ...(d.sections ?? []).map((s) => s.content)]))
    expect(contents.some((c) => c.includes('<table'))).toBe(true)
    expect(contents.some((c) => c.includes('<img'))).toBe(true)
    for (const c of contents) {
      // The browser parser normalizes tables (adds <tbody>) and void tags, so compare parsed DOM.
      const expected = document.createElement('div')
      expected.innerHTML = c
      expect(sanitizeHtml(c)).toBe(expected.innerHTML)
    }
  })
})

describe('sanitizeHtmlReport: telt verwijderde afbeeldingen (#4)', () => {
  it.each([
    ['<img src="https://tracker.example/p.png">', 1],
    ['<img src="//tracker.example/p.png">', 1],
    ['<img src="http://a.example/1.png"><p>x</p><img src="https://b.example/2.png">', 2],
    ['<img src=x onerror="alert(1)">', 1],
    ['<img>', 1],
    ['<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">', 1],
    [`<img src="${PNG}">`, 0],
    ['<p>geen afbeelding</p>', 0],
  ])('%s -> %i verwijderd', (html, n) => {
    expect(sanitizeHtmlReport(html).removedImages).toBe(n)
  })

  it('verwijdert srcset met een externe URL, ook als src een geldige data-URL is', () => {
    const r = sanitizeHtmlReport(`<img src="${PNG}" srcset="https://tracker.example/p.png 2x">`)
    expect(r.html).not.toContain('tracker.example')
    expect(r.html).not.toContain('srcset')
    expect(r.removedImages).toBe(0)
  })

  it('begint elke aanroep opnieuw bij 0', () => {
    sanitizeHtmlReport('<img src="https://x.example/a.png">')
    expect(sanitizeHtmlReport('<p>a</p>').removedImages).toBe(0)
  })

  it('geeft exact dezelfde html als sanitizeHtml', () => {
    const inputs = [
      '<p>a</p><img src="https://x.example/a.png">',
      `<p><strong>b</strong></p><img src="${PNG}" alt="x"><table><tr><td colspan="2">c</td></tr></table>`,
      '<a href="javascript:alert(1)">x</a><a href="https://ok.example" target="_blank">ok</a>',
      '',
    ]
    for (const html of inputs) expect(sanitizeHtmlReport(html).html).toBe(sanitizeHtml(html))
  })

  it('geeft een lege string en 0 bij niet-string invoer', () => {
    expect(sanitizeHtmlReport({ toString: () => '<img src="https://x">' })).toEqual({ html: '', removedImages: 0 })
  })
})

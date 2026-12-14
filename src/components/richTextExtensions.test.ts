import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/react'
import { createRichTextEditorProps, richTextExtensions, shrinkNewImages, type RichTextEditorOptions } from './richTextExtensions'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const TRACKER = '<p>Zie hieronder</p><img src="https://tracker.example/pixel.png?u=42">'

let editor: Editor | undefined
afterEach(() => editor?.destroy())

// jsdom has no ClipboardEvent; pasteHTML only hands the event to handlePaste hooks.
const paste = (e: Editor, html: string) => e.view.pasteHTML(html, new Event('paste') as ClipboardEvent)

function makeEditor(content = '', options: RichTextEditorOptions = {}) {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: richTextExtensions,
    content,
    editorProps: createRichTextEditorProps(options),
  })
  return editor
}

// The editor DOM is live (contenteditable): an <img> with an external src in it is
// fetched by the browser immediately, before onUpdate could sanitize the stored value.
const externalImgsInDom = (e: Editor) => e.view.dom.querySelectorAll('img[src]:not([src^="data:"])').length

describe('rich text editor: pasted / dropped content', () => {
  it('drops an external tracking image on paste, before it reaches the editor DOM', () => {
    const e = makeEditor()
    paste(e, TRACKER)
    expect(externalImgsInDom(e)).toBe(0)
    expect(e.getHTML()).not.toContain('tracker.example')
    expect(e.getHTML()).toContain('Zie hieronder')
  })

  it('strips script vectors on paste', () => {
    const e = makeEditor()
    paste(e, '<p onclick="alert(1)">a</p><img src=x onerror="alert(1)"><a href="javascript:alert(1)">b</a>')
    expect(e.view.dom.innerHTML).not.toMatch(/onclick|onerror|javascript:/i)
  })

  it('keeps an embedded image on paste', () => {
    const e = makeEditor()
    paste(e, `<p>x</p><img src="${PNG}">`)
    expect(e.view.dom.querySelector('img')?.getAttribute('src')).toBe(PNG)
  })

  // Second line: the schema itself refuses non-data-URL images, so paths that do not go
  // through transformPastedHTML (setContent, future code) cannot insert one either.
  it('the image node refuses an external src even without the paste hook', () => {
    const e = makeEditor(TRACKER)
    expect(externalImgsInDom(e)).toBe(0)
    e.commands.setContent('<img src="https://tracker.example/b.png">')
    expect(externalImgsInDom(e)).toBe(0)
    e.commands.setImage({ src: 'https://tracker.example/c.png' })
    expect(externalImgsInDom(e)).toBe(0)
    expect(e.getHTML()).not.toContain('tracker.example')
  })
})

describe('rich text editor: geweigerde afbeeldingen worden meteen gemeld (#4)', () => {
  it('meldt een externe afbeelding bij het plakken en laat ze niet in het document', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused })
    paste(e, TRACKER)
    expect(onImagesRefused).toHaveBeenCalledExactlyOnceWith(1, 'external')
    expect(e.getJSON().content?.some((n) => n.type === 'image')).toBe(false)
    expect(externalImgsInDom(e)).toBe(0)
  })

  it('telt meerdere geweigerde afbeeldingen in één keer', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused })
    paste(e, `<img src="https://a.example/1.png"><img src="${PNG}"><img src="http://b.example/2.png">`)
    expect(onImagesRefused).toHaveBeenCalledExactlyOnceWith(2, 'external')
    expect(e.view.dom.querySelectorAll('img').length).toBe(1)
  })

  it('meldt niets bij een ingebedde afbeelding of gewone tekst', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused })
    paste(e, `<p>x</p><img src="${PNG}">`)
    paste(e, '<p>gewoon tekst</p>')
    expect(onImagesRefused).not.toHaveBeenCalled()
  })
})

describe('createRichTextEditorProps().transformPastedHTML', () => {
  // Tested on its own, so a regression in one layer is not masked by the schema.
  it('sanitizes the raw clipboard HTML', () => {
    const out = createRichTextEditorProps().transformPastedHTML!(TRACKER, undefined as never)
    expect(out).not.toContain('tracker.example')
    expect(out).toContain('Zie hieronder')
  })
})

describe('shrinkNewImages: geplakte data-URL-afbeeldingen verkleinen (#4)', () => {
  const BIG = 'data:image/png;base64,QklHQklH'
  const SMALL = 'data:image/jpeg;base64,/9j/c21hbGw='
  const srcs = (e: Editor) => [...e.view.dom.querySelectorAll('img')].map((i) => i.getAttribute('src'))

  it('vervangt een nieuwe afbeelding door de verkleinde versie', async () => {
    const e = makeEditor()
    paste(e, `<p>a</p><img src="${BIG}" alt="x">`)
    const shrink = vi.fn(async () => SMALL)
    await shrinkNewImages(e, new Map(), shrink)
    expect(shrink).toHaveBeenCalledExactlyOnceWith(BIG)
    expect(srcs(e)).toEqual([SMALL])
    expect(e.view.dom.querySelector('img')?.getAttribute('alt')).toBe('x')
  })

  it('controleert dezelfde bron maar één keer en past een gekend resultaat meteen toe', async () => {
    const e = makeEditor()
    const seen = new Map<string, string>()
    const shrink = vi.fn(async () => SMALL)
    // Tekst rond de afbeelding, zodat de tweede plak niet de geselecteerde afbeelding vervangt.
    paste(e, `<p>a</p><img src="${BIG}"><p>b</p>`)
    await shrinkNewImages(e, seen, shrink)
    paste(e, `<p>c</p><img src="${BIG}"><p>d</p>`)
    await shrinkNewImages(e, seen, shrink)
    expect(shrink).toHaveBeenCalledOnce()
    expect(srcs(e)).toEqual([SMALL, SMALL])
  })

  it('slaat de afbeeldingen over die al in de inhoud stonden', async () => {
    const e = makeEditor(`<img src="${BIG}">`)
    const shrink = vi.fn(async () => SMALL)
    await shrinkNewImages(e, new Map([[BIG, BIG]]), shrink)
    expect(shrink).not.toHaveBeenCalled()
    expect(srcs(e)).toEqual([BIG])
  })

  it('neemt het verkleinen niet op in de undo-geschiedenis: één keer ongedaan maken haalt de plak weg', async () => {
    const e = makeEditor('<p>a</p>')
    paste(e, `<img src="${BIG}">`)
    // Later dan de groeperingstijd van de history (500 ms), zoals bij een echte decode.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 5000)
      await shrinkNewImages(e, new Map(), async () => SMALL)
      expect(srcs(e)).toEqual([SMALL])
      e.commands.undo()
      expect(srcs(e)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('doet niets als de afbeelding intussen verwijderd werd of de editor weg is', async () => {
    const e = makeEditor()
    paste(e, `<img src="${BIG}">`)
    let resolve!: (v: string) => void
    const p = shrinkNewImages(e, new Map(), () => new Promise((r) => { resolve = r }))
    e.commands.setContent('<p>leeg</p>')
    resolve(SMALL)
    await p
    expect(srcs(e)).toEqual([])
    const e2 = makeEditor()
    paste(e2, `<img src="${BIG}">`)
    const p2 = shrinkNewImages(e2, new Map(), () => new Promise((r) => { resolve = r }))
    e2.destroy()
    resolve(SMALL)
    await expect(p2).resolves.toBeUndefined()
  })

  it('houdt het origineel als verkleinen mislukt', async () => {
    const e = makeEditor()
    paste(e, `<img src="${BIG}">`)
    await shrinkNewImages(e, new Map(), async () => { throw new Error('kan niet') })
    expect(srcs(e)).toEqual([BIG])
  })
})

describe('plakken boven de harde limiet van 10 MB (ADR-0003 punt 6)', () => {
  it('laat de afbeeldingen weg, houdt de tekst en meldt het', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused, remainingBytes: () => 10 })
    paste(e, `<p>tekst blijft</p><img src="${PNG}"><img src="${PNG}">`)
    expect(e.view.dom.querySelectorAll('img').length).toBe(0)
    expect(e.getHTML()).toContain('tekst blijft')
    expect(onImagesRefused).toHaveBeenCalledExactlyOnceWith(2, 'tooLarge')
  })

  it('laat afbeeldingen toe die nog passen', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused, remainingBytes: () => 1_000_000 })
    paste(e, `<img src="${PNG}">`)
    expect(e.view.dom.querySelectorAll('img').length).toBe(1)
    expect(onImagesRefused).not.toHaveBeenCalled()
  })

  it('weigert geen gewone tekst, ook niet als het plan vol is', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused, remainingBytes: () => 0 })
    paste(e, '<p>alleen tekst</p>')
    expect(e.getHTML()).toContain('alleen tekst')
    expect(onImagesRefused).not.toHaveBeenCalled()
  })

  it('meldt externe en te grote afbeeldingen elk apart', () => {
    const onImagesRefused = vi.fn()
    const e = makeEditor('', { onImagesRefused, remainingBytes: () => 0 })
    paste(e, `<img src="https://tracker.example/a.png"><img src="${PNG}">`)
    expect(onImagesRefused).toHaveBeenNthCalledWith(1, 1, 'external')
    expect(onImagesRefused).toHaveBeenNthCalledWith(2, 1, 'tooLarge')
    expect(e.view.dom.querySelectorAll('img').length).toBe(0)
  })
})

// #2: the CSP (style-src 'self') blocks style attributes. Tables must never put one in the
// editor DOM or in the stored HTML; widths travel as width attributes instead.
describe('rich text editor: tables without style attributes', () => {
  const TABLE =
    '<table><tbody><tr><th colwidth="120"><p>Dag</p></th><th><p>Vak</p></th></tr>' +
    '<tr><td colwidth="120"><p>Ma</p></td><td><p>Wiskunde</p></td></tr></tbody></table>'

  it('writes column widths as attributes, not as style', () => {
    const e = makeEditor(TABLE)
    expect(e.getHTML()).not.toMatch(/style=/)
    expect(e.getHTML()).toContain('<colgroup><col width="120"><col></colgroup>')
    expect(e.view.dom.querySelectorAll('[style]')).toHaveLength(0)
  })

  it('gives the table a total width only when every column has one', () => {
    const e = makeEditor(TABLE.replace('<th><p>Vak', '<th colwidth="80"><p>Vak').replace('<td><p>Wiskunde', '<td colwidth="80"><p>Wiskunde'))
    expect(e.getHTML()).toMatch(/^<table width="200"><colgroup><col width="120"><col width="80"><\/colgroup>/)
  })

  it('reads widths from older HTML with style and drops that style', () => {
    const e = makeEditor('<table style="width: 300px"><colgroup><col style="width: 120px"></colgroup><tbody><tr><td colwidth="120"><p>a</p></td></tr></tbody></table>')
    expect(e.getHTML()).toMatch(/^<table width="120"><colgroup><col width="120"><\/colgroup>/)
    expect(e.getHTML()).not.toMatch(/style=/)
  })
})

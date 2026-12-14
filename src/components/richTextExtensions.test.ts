import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/react'
import { createRichTextEditorProps, richTextExtensions, type RichTextEditorOptions } from './richTextExtensions'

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

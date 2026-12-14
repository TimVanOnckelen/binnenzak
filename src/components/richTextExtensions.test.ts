import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/react'
import { richTextEditorProps, richTextExtensions } from './richTextExtensions'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const TRACKER = '<p>Zie hieronder</p><img src="https://tracker.example/pixel.png?u=42">'

let editor: Editor | undefined
afterEach(() => editor?.destroy())

// jsdom has no ClipboardEvent; pasteHTML only hands the event to handlePaste hooks.
const paste = (e: Editor, html: string) => e.view.pasteHTML(html, new Event('paste') as ClipboardEvent)

function makeEditor(content = '') {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: richTextExtensions,
    content,
    editorProps: richTextEditorProps,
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

describe('richTextEditorProps.transformPastedHTML', () => {
  // Tested on its own, so a regression in one layer is not masked by the schema.
  it('sanitizes the raw clipboard HTML', () => {
    const out = richTextEditorProps.transformPastedHTML!(TRACKER, undefined as never)
    expect(out).not.toContain('tracker.example')
    expect(out).toContain('Zie hieronder')
  })
})

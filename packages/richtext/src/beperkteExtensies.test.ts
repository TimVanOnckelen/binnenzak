import { Editor } from '@tiptap/react'
import { describe, expect, it } from 'vitest'
import { beperkteExtensies, createRichTextEditorProps } from './richTextExtensions'
import { sanitizeHtml } from './sanitize'

const maak = (content = '') =>
  new Editor({
    element: document.createElement('div'),
    extensions: beperkteExtensies,
    content,
    editorProps: createRichTextEditorProps({ profile: 'beperkt' }),
  })

const TOEGESTAAN = new Set(['p', 'br', 'strong', 'em', 'ul', 'li'])
const tags = (html: string) => Array.from(new Set(Array.from(html.matchAll(/<([a-z0-9]+)/g), (m) => m[1])))

describe('beperkteExtensies', () => {
  it('bevat geen Link, Heading, Code, Blockquote, Strike, Image of Table in het schema', () => {
    const e = maak()
    const namen = Object.keys(e.schema.nodes).concat(Object.keys(e.schema.marks))
    for (const verboden of ['link', 'heading', 'code', 'codeBlock', 'blockquote', 'strike', 'image', 'table', 'orderedList', 'underline']) {
      expect(namen).not.toContain(verboden)
    }
    e.destroy()
  })

  it('maakt van een getypte URL geen <a>', () => {
    const e = maak('<p></p>')
    e.commands.focus()
    e.commands.insertContent('zie https://voorbeeld.example/pad en www.voorbeeld.example ')
    expect(e.getHTML()).not.toContain('<a')
    expect(e.getHTML()).toContain('https://voorbeeld.example/pad')
    e.destroy()
  })

  it('maakt van een geplakte of gezette link of URL geen <a>', () => {
    const e = maak('<p><a href="https://voorbeeld.example">tekst</a> https://x.example</p>')
    expect(e.getHTML()).not.toContain('<a')
    expect(e.getHTML()).not.toContain('href')
    e.commands.setContent('<p>https://y.example</p>')
    expect(e.getHTML()).toBe('<p>https://y.example</p>')
    e.destroy()
  })

  it.each([
    '<p>a <b>b</b> <i>c</i> <s>d</s> <u>e</u> <code>f</code></p>',
    '<h1>Kop</h1><blockquote><p>q</p></blockquote><pre><code>x</code></pre>',
    '<ol><li>een</li></ol><ul><li>a</li><li>b<br>c</li></ul><hr>',
    '<table><tr><td>cel</td></tr></table><p><img src="https://x.example/p.png">t</p>',
    '<p style="color:red" class="x" onclick="alert(1)">a</p>',
    '<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>',
  ])('geeft alleen de subset en is stabiel onder sanitizeHtml: %s', (invoer) => {
    const e = maak(invoer)
    const html = e.getHTML()
    for (const t of tags(html)) expect(TOEGESTAAN.has(t), `${t} in ${html}`).toBe(true)
    expect(sanitizeHtml(html, 'beperkt')).toBe(html)
    e.destroy()
  })
})

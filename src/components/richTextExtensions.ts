import type { EditorProps } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { Image } from '@tiptap/extension-image'
import { isSafeImageDataUrl, sanitizeHtmlReport } from '../sanitize'

/*
 * Image node that only ever holds an embedded data-URL (ADR-0003 punt 6, issue #51).
 *
 * Why: the editor DOM is live. If an <img src="https://..."> enters the ProseMirror
 * document (paste, drop, setContent, setImage), the browser fetches it immediately,
 * before onUpdate can sanitize the stored value. A tracking pixel would reveal IP,
 * time and app origin to a third party (ADR-0001, #4). So the schema itself refuses
 * such images, independent of the paste hook below.
 */
const SafeImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (el: HTMLElement) => (isSafeImageDataUrl(el.getAttribute('src')) ? el.getAttribute('src') : null),
        // Covers setImage()/JSON content that never passed through parseHTML.
        renderHTML: (attrs: { src?: unknown }) => (isSafeImageDataUrl(attrs.src) ? { src: attrs.src } : {}),
      },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'img[src]',
        // Returning false makes ProseMirror skip the node entirely (no empty image box).
        getAttrs: (el) => (isSafeImageDataUrl((el as HTMLElement).getAttribute('src')) ? null : false),
      },
    ]
  },
}).configure({ allowBase64: true })

export const richTextExtensions = [
  StarterKit,
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  SafeImage,
]

export type ImageRefusal = 'external'

export interface RichTextEditorOptions {
  /**
   * Called when pasted/dropped images were removed. Why: without it the image vanishes
   * silently and the user only notices later (#4); now the UI can say so right away.
   */
  onImagesRefused?: (count: number, reason: ImageRefusal) => void
}

/*
 * Pasted and dropped HTML is untrusted (web pages, mails). ProseMirror runs this hook for
 * both, on the raw string, before parsing it in a detached document, so nothing in it
 * is rendered or fetched first. Same allowlist as import and rendering.
 */
export function createRichTextEditorProps({ onImagesRefused }: RichTextEditorOptions = {}): EditorProps {
  return {
    transformPastedHTML: (html) => {
      const { html: clean, removedImages } = sanitizeHtmlReport(html)
      if (removedImages > 0) onImagesRefused?.(removedImages, 'external')
      return clean
    },
  }
}

/**
 * Downscales images that entered the editor (paste, drop) to max 1600 px (ADR-0003 punt 6).
 *
 * `seen` maps each checked src to its result (the same string when nothing changed). A src is
 * marked before the await, so overlapping runs never decode the same image twice; a src that
 * shows up again (paste twice, redo) gets the known result without decoding.
 *
 * Racing with typing/undo: the image is looked up again by src after the await, on the state
 * at that moment, and is only replaced if it still exists. The step is kept out of the undo
 * history, so one undo removes the paste instead of first restoring the large image.
 */
export async function shrinkNewImages(
  editor: Editor,
  seen: Map<string, string>,
  shrink: (src: string) => Promise<string>,
): Promise<void> {
  const replaceSrc = (from: string, to: string) => {
    if (editor.isDestroyed || from === to) return
    const tr = editor.state.tr
    editor.state.doc.descendants((node, pos) => {
      // An image is a leaf of size 1, so setNodeMarkup does not shift other positions.
      if (node.type.name === 'image' && node.attrs.src === from) tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: to })
    })
    if (!tr.docChanged) return
    tr.setMeta('addToHistory', false)
    editor.view.dispatch(tr)
  }

  const todo = new Set<string>()
  editor.state.doc.descendants((node) => {
    const src: unknown = node.attrs.src
    if (node.type.name === 'image' && isSafeImageDataUrl(src)) todo.add(src)
  })
  for (const src of todo) {
    const known = seen.get(src)
    if (known !== undefined) {
      replaceSrc(src, known)
      continue
    }
    seen.set(src, src)
    let next: string
    try {
      next = await shrink(src)
    } catch {
      // Already a safe embedded image; keeping it beats losing it.
      continue
    }
    seen.set(src, next)
    seen.set(next, next)
    replaceSrc(src, next)
  }
}

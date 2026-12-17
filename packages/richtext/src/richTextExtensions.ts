import type { EditorProps } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { mergeAttributes } from '@tiptap/react'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { ListItem } from '@tiptap/extension-list'
import { Image } from '@tiptap/extension-image'
import { isSafeImageDataUrl, sanitizeHtmlReport, type SanitizeProfile } from './sanitize'
import { utf8Length } from '@binnenzak/core'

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

/*
 * Table that writes column widths as `width` attributes instead of `style` (#2).
 *
 * Why: tiptap's own renderHTML puts `style="width: …px"` on <table> and <col>. The CSP
 * (style-src 'self') blocks style attributes, so in the editor and the preview they never
 * applied and only caused violations. A presentational width attribute is not CSS, the CSP
 * leaves it alone, and the sanitizer keeps it (numeric, on table/col only). Tiptap reads the
 * width back from the cell's `colwidth` attribute, so editing round-trips unchanged.
 * Not resizable: column resizing (prosemirror-tables) is not used.
 * `View: null` (tiptap >= 3.3x): without it tiptap mounts its own node view, which sets style
 * attributes on <table> and <col> through the DOM, so the CSP blocks them again.
 */
const CspSafeTable = Table.extend({
  renderHTML({ node, HTMLAttributes }) {
    const cols: [string, Record<string, string>][] = []
    let total = 0
    let fixed = true
    const row = node.firstChild
    for (let i = 0; row && i < row.childCount; i++) {
      const { colspan, colwidth } = row.child(i).attrs as { colspan: number; colwidth: number[] | null }
      for (let j = 0; j < colspan; j++) {
        const w = colwidth?.[j]
        if (w) total += w
        else fixed = false
        cols.push(['col', w ? { width: String(w) } : {}])
      }
    }
    // A user style on the table (from tiptap's attribute) is dropped for the same reason.
    const attrs = mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)
    delete attrs.style
    return ['table', fixed && total > 0 ? { ...attrs, width: String(total) } : attrs, ['colgroup', {}, ...cols], ['tbody', 0]]
  },
})

export const richTextExtensions = [
  StarterKit,
  CspSafeTable.configure({ resizable: false, View: null }),
  TableRow,
  TableHeader,
  TableCell,
  SafeImage,
]

/*
 * Schema voor het profiel `beperkt` (signaleringsplan §3.3.1): alleen Document, Paragraph, Text,
 * HardBreak, Bold, Italic, BulletList, ListItem en Undo/Redo. Verdediging in de diepte voor
 * ADR-0001 en ADR-0003 punt 6: wat niet in het schema zit, kan niet ontstaan, ook niet door
 * typen. Geen Link (dus geen autolink: een getypte URL blijft tekst), Heading, Code, CodeBlock,
 * Blockquote, Strike, Image of Table. De rest van StarterKit gaat uit via `configure`, zodat er
 * geen extra tiptap-subpakket nodig is.
 */
// Een li bevat alleen alinea's: geen geneste lijst, want het profiel kent één niveau (§3.3.1).
const FlatListItem = ListItem.extend({ content: 'paragraph+' })

export const beperkteExtensies = [
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    dropcursor: false,
    gapcursor: false,
    heading: false,
    horizontalRule: false,
    link: false,
    listItem: false,
    listKeymap: false,
    orderedList: false,
    strike: false,
    trailingNode: false,
    underline: false,
  }),
  FlatListItem,
]

export type ImageRefusal = 'external' | 'tooLarge'

export interface RichTextEditorOptions {
  /**
   * Called when pasted/dropped images were removed. Why: without it the image vanishes
   * silently and the user only notices later (#4); now the UI can say so right away.
   */
  onImagesRefused?: (count: number, reason: ImageRefusal) => void
  /**
   * Bytes the plan may still grow (hard limit of 10 MB, ADR-0003 punt 6). Pasted images that
   * do not fit are left out; text always fits. Measured before downscaling, so on the safe side.
   */
  remainingBytes?: () => number
  /** Sanitizerprofiel voor geplakte HTML. Standaard `gezinsplan`. */
  profile?: SanitizeProfile
}

/** Removes all <img> from sanitized HTML. A <template> is inert: nothing in it is loaded. */
function withoutImages(html: string): { html: string; count: number } {
  const t = document.createElement('template')
  t.innerHTML = html
  const imgs = t.content.querySelectorAll('img')
  imgs.forEach((img) => img.remove())
  return { html: t.innerHTML, count: imgs.length }
}

/*
 * Pasted and dropped HTML is untrusted (web pages, mails). ProseMirror runs this hook for
 * both, on the raw string, before parsing it in a detached document, so nothing in it
 * is rendered or fetched first. Same allowlist as import and rendering.
 */
/*
 * Met `profile: 'beperkt'` hoort `beperkteExtensies` als schema; het filter hier vangt dan de
 * rest af voor het parsen. De weergave van opgeslagen HTML gaat altijd nog door `sanitizeHtml(…, 'beperkt')`.
 */
export function createRichTextEditorProps({ onImagesRefused, remainingBytes, profile = 'gezinsplan' }: RichTextEditorOptions = {}): EditorProps {
  return {
    transformPastedHTML: (html) => {
      const { html: clean, removedImages } = sanitizeHtmlReport(html, profile)
      if (removedImages > 0) onImagesRefused?.(removedImages, 'external')
      if (remainingBytes && /<img\b/i.test(clean) && utf8Length(JSON.stringify(clean)) > remainingBytes()) {
        const stripped = withoutImages(clean)
        onImagesRefused?.(stripped.count, 'tooLarge')
        return stripped.html
      }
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

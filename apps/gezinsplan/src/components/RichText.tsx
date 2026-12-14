import { Button } from '@binnenzak/ui'
import { t } from '../i18n'
import { useContext, useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import qrcode from 'qrcode-generator'
import { isEmptyHtml } from '../model'
import { sanitizeHtml } from '../sanitize'
import { dataUrlToSafeImageDataUrl, pickedImageToDataUrl } from '../imageUpload'
import { createRichTextEditorProps, richTextExtensions, shrinkNewImages, type ImageRefusal } from './richTextExtensions'
import { useNotice } from './useNotice'
import { PlanContext } from './PlanContext'
import { PLAN_MAX_BYTES, fitsInPlan, jsonBytes } from '../planSize'
import { TEXT_IMAGE_TOO_LARGE } from './texts'

// Teksten als constanten, zodat ze later makkelijk naar i18n verhuizen.
const textImagesRefused = (n: number, reason: ImageRefusal) => {
  if (reason === 'tooLarge') {
    return n === 1
      ? 'De geplakte afbeelding werd niet toegevoegd: een plan mag hoogstens 10 MB groot zijn.'
      : `${n} geplakte afbeeldingen werden niet toegevoegd: een plan mag hoogstens 10 MB groot zijn.`
  }
  return n === 1
    ? 'De geplakte afbeelding komt van een externe website en werd niet toegevoegd. Bewaar ze eerst en voeg ze toe met de knop Afbeelding.'
    : `${n} geplakte afbeeldingen komen van een externe website en werden niet toegevoegd. Bewaar ze eerst en voeg ze toe met de knop Afbeelding.`
}

/*
 * Size of the plan, for the 10 MB limit. Read from the context without requiring it, so the
 * editor also works outside a plan (tests, future reuse); there is then no plan to limit.
 */
const usePlanBytes = (): (() => number) => useContext(PlanContext)?.planBytes ?? noPlan
const noPlan = () => 0

interface RichTextProps {
  value: string
  onChange: (html: string) => void
  placeholder?: string
  /** Start in edit mode with the cursor at the end (e.g. a point that was just added). */
  autoFocus?: boolean
  onDone?: () => void
  /** Pressing Enter on an empty last line asks the parent to add a next item. */
  onEnterAtEnd?: () => void
  className?: string
}

/**
 * Shows formatted text; clicking it turns it into an editor in place.
 * Only one tiptap instance exists per field while it is being edited.
 */
export function RichText({ value, onChange, placeholder, autoFocus, onDone, onEnterAtEnd, className }: RichTextProps) {
  const [editing, setEditing] = useState(!!autoFocus)
  const empty = isEmptyHtml(value)

  if (!editing) {
    return (
      <div
        className={`rt rt-view ${empty ? 'rt-empty' : ''} ${className ?? ''}`}
        role="button"
        tabIndex={0}
        aria-label={empty ? placeholder : 'Tekst bewerken'}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return
          setEditing(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setEditing(true)
          }
        }}
        {...(empty ? { children: placeholder } : { dangerouslySetInnerHTML: { __html: sanitizeHtml(value) } })}
      />
    )
  }

  return (
    <ActiveEditor
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={className}
      onEnterAtEnd={onEnterAtEnd}
      onClose={() => {
        setEditing(false)
        onDone?.()
      }}
    />
  )
}

function ActiveEditor({
  value,
  onChange,
  onClose,
  onEnterAtEnd,
  placeholder,
  className,
}: {
  value: string
  onChange: (html: string) => void
  onClose: () => void
  onEnterAtEnd?: () => void
  placeholder?: string
  className?: string
}) {
  // While a file picker or prompt is open the editor loses focus; don't close it then.
  const busyRef = useRef(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  // notify and planBytes are stable functions, so capturing them once in useEditor is safe.
  const { notify } = useNotice()
  const planBytes = usePlanBytes()
  const enterRef = useRef(onEnterAtEnd)
  useEffect(() => {
    enterRef.current = onEnterAtEnd
  }, [onEnterAtEnd])

  const editor = useEditor({
    // The image node only accepts data-URLs (see richTextExtensions.ts).
    extensions: richTextExtensions,
    // Tiptap would add its base CSS as a <style> tag, which the CSP blocks (#2). The same rules
    // are in app.css.
    injectCSS: false,
    // Sanitize before tiptap parses it: defence in depth on top of the schema.
    content: sanitizeHtml(value),
    autofocus: 'end',
    editorProps: {
      // Pasted/dropped HTML is sanitized before it is parsed, so external images and
      // script vectors never reach the live editor DOM. Refused images are reported at once.
      ...createRichTextEditorProps({
        onImagesRefused: (n, reason) => notify({ tone: 'warning', text: textImagesRefused(n, reason) }),
        remainingBytes: () => PLAN_MAX_BYTES - planBytes(),
      }),
      attributes: { 'aria-label': placeholder ?? 'Tekst', class: 'rt' },
      handleKeyDown: (view, event) => {
        if (event.key === 'Escape') {
          onClose()
          return true
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          onClose()
          return true
        }
        // Enter at the very end of a single-paragraph point → new point.
        if (event.key === 'Enter' && !event.shiftKey && enterRef.current) {
          const { state } = view
          const atEnd = state.selection.empty && state.selection.from >= state.doc.content.size - 1
          const plain = state.doc.childCount === 1 && state.doc.firstChild?.type.name === 'paragraph'
          if (atEnd && plain) {
            onClose()
            enterRef.current()
            return true
          }
        }
        return false
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : sanitizeHtml(editor.getHTML())),
    onBlur: ({ event }) => {
      const next = (event as FocusEvent).relatedTarget as Node | null
      if (busyRef.current || (next && wrapRef.current?.contains(next))) return
      onClose()
    },
  })

  /*
   * Pasted/dropped data-URL images are downscaled to 1600 px (ADR-0003 punt 6) after they
   * landed, because decoding is async and transformPastedHTML is not. Images already in the
   * content when editing starts are left alone: opening a field must not change the plan.
   */
  const seenRef = useRef(new Map<string, string>())
  useEffect(() => {
    if (!editor) return
    const seen = seenRef.current
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'image' && typeof node.attrs.src === 'string') seen.set(node.attrs.src, node.attrs.src)
    })
    const run = () => void shrinkNewImages(editor, seen, (src) => dataUrlToSafeImageDataUrl(src))
    editor.on('update', run)
    return () => {
      editor.off('update', run)
    }
  }, [editor])

  return (
    <div ref={wrapRef} className={`rt-editing ${className ?? ''}`}>
      {editor && <Toolbar editor={editor} busyRef={busyRef} onDone={onClose} />}
      <EditorContent editor={editor} />
    </div>
  )
}

function Toolbar({ editor, busyRef, onDone }: { editor: Editor; busyRef: React.MutableRefObject<boolean>; onDone: () => void }) {
  // Re-render on selection changes so active states stay correct.
  const [, force] = useState(0)
  const { notify } = useNotice()
  const planBytes = usePlanBytes()
  useEffect(() => {
    const rerender = () => force((n) => n + 1)
    editor.on('transaction', rerender)
    return () => {
      editor.off('transaction', rerender)
    }
  }, [editor])

  const insertImage = () => {
    busyRef.current = true
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      busyRef.current = false
      if (!file) return
      // Converts/downscales to a format the sanitizer keeps, or tells the user why not,
      // instead of showing an image that silently disappears on the next save.
      void pickedImageToDataUrl(file).then((r) => {
        // Hard limit of 10 MB per plan (ADR-0003 punt 6).
        if (r.ok && fitsInPlan(planBytes(), jsonBytes(r.src))) return editor.chain().focus().setImage({ src: r.src }).run()
        // Eerst terug in de editor, dan de melding met focus: na het sluiten keert de focus zo
        // terug naar de editor in plaats van naar het bovenaan gelegen begin van de pagina.
        editor.commands.focus()
        notify({ tone: 'error', text: r.ok ? TEXT_IMAGE_TOO_LARGE : r.message, focus: true })
      })
    }
    input.oncancel = () => {
      busyRef.current = false
      editor.commands.focus()
    }
    input.click()
  }

  const insertQr = () => {
    busyRef.current = true
    const text = window.prompt('Tekst of internetadres voor de QR-code.\n\nZet geen namen of andere gegevens over iemand in de code: iedereen met een camera kan hem lezen.')?.trim()
    busyRef.current = false
    if (!text) return editor.commands.focus()
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    editor.chain().focus().setImage({ src: qr.createDataURL(6, 4), alt: `QR-code: ${text}` }).run()
  }

  return (
    <div className="rt-toolbar" role="toolbar" aria-label={t('richText.opmaak')}>
      <Tb title={t('richText.vetCtrlB')} onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')}><b>B</b></Tb>
      <Tb title={t('richText.cursiefCtrlI')} onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')}><i>I</i></Tb>
      <Tb title={t('richText.opsomming')} onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')}>{t('richText.lijst')}</Tb>
      <Tb title={t('richText.genummerdeLijst')} onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')}>{t('richText.1Lijst')}</Tb>
      <span className="tb-sep" />
      <Tb title={t('richText.tabelInvoegen')} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()}>{t('richText.tabel')}</Tb>
      {editor.isActive('table') && <Tb title={t('richText.rijToevoegen')} onClick={() => editor.chain().focus().addRowAfter().run()}>{t('richText.rij')}</Tb>}
      {editor.isActive('table') && <Tb title={t('richText.kolomToevoegen')} onClick={() => editor.chain().focus().addColumnAfter().run()}>{t('richText.kolom')}</Tb>}
      {editor.isActive('table') && <Tb title={t('richText.tabelVerwijderen')} onClick={() => editor.chain().focus().deleteTable().run()}>{t('richText.tabelWeg')}</Tb>}
      <Tb title={t('richText.afbeeldingInvoegen')} onClick={() => insertImage()}>{t('richText.afbeelding')}</Tb>
      <Tb title={t('richText.qrCodeInvoegen')} onClick={() => insertQr()}>{t('richText.qrCode')}</Tb>
      <span className="tb-fill" />
      <Tb title={t('richText.klaarMetBewerkenEsc')} onClick={onDone}>{t('richText.klaar')}</Tb>
    </div>
  )
}

function Tb({ title, onClick, active = false, children }: { title: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <Button
      variant="bare"
      className={`tb ${active ? 'on' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault() /* keep focus in the editor */}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

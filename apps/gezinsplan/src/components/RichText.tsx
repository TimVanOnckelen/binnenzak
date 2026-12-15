import { Button, noticeTextId } from '@binnenzak/ui'
import { t } from '../i18n'
import { qrAlt } from '../types/planDSL'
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
import { textImageTooLarge } from './texts'

/** Vast id van de melding over een geweigerde afbeelding: de knop "Afbeelding" wijst ze aan (WCAG 3.3.1). */
export const AFBEELDING_MELDING_ID = 'afbeelding-geweigerd'

const textImagesRefused = (n: number, reason: ImageRefusal) =>
  t(reason === 'tooLarge' ? 'richText.afbeeldingenTeGroot' : 'richText.afbeeldingenExtern', { n })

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
  const viewRef = useRef<HTMLDivElement>(null)
  const refocus = useRef(false)
  // Na een geweigerde afbeelding hoort de melding bij dit veld (WCAG 3.3.1), ook nadat de editor
  // sloot doordat de focus naar de melding ging. De live region zorgt voor de aankondiging
  // (4.1.3). Een verwijzing naar een melding die al gesloten is, negeren hulpmiddelen.
  const [geweigerd, setGeweigerd] = useState(false)
  const beschrijving = geweigerd ? noticeTextId(AFBEELDING_MELDING_ID) : undefined

  // Na sluiten met Escape, Ctrl+Enter of Klaar: de focus terug op het veld (WCAG 2.4.3).
  useEffect(() => {
    if (editing || !refocus.current) return
    refocus.current = false
    viewRef.current?.focus()
  }, [editing])

  if (!editing) {
    return (
      <div
        ref={viewRef}
        className={`rt rt-view ${empty ? 'rt-empty' : ''} ${className ?? ''}`}
        role="button"
        tabIndex={0}
        // Met tekst erin is de naam die tekst zelf (WCAG 2.5.3: de naam bevat de zichtbare tekst);
        // dat het bewerkbaar is, staat in de beschrijving. Leeg: het plaatsaanduidingstekstje.
        aria-describedby={beschrijving}
        {...(empty ? { 'aria-label': placeholder } : { 'aria-description': t('richText.tekstBewerken') })}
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
      beschrijving={beschrijving}
      onGeweigerd={setGeweigerd}
      onClose={(terugNaarVeld) => {
        if (terugNaarVeld) refocus.current = true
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
  beschrijving,
  onGeweigerd,
  placeholder,
  className,
}: {
  beschrijving?: string
  onGeweigerd: (geweigerd: boolean) => void
  value: string
  onChange: (html: string) => void
  onClose: (terugNaarVeld?: boolean) => void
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
        onImagesRefused: (n, reason) => {
          notify({ tone: 'warning', id: AFBEELDING_MELDING_ID, text: textImagesRefused(n, reason) })
          onGeweigerd(true) // een stabiele setState, net als notify
        },
        remainingBytes: () => PLAN_MAX_BYTES - planBytes(),
      }),
      attributes: { 'aria-label': placeholder ?? t('richText.tekst'), class: 'rt' },
      handleKeyDown: (view, event) => {
        if (event.key === 'Escape') {
          onClose(true)
          return true
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          onClose(true)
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
      {editor && <Toolbar editor={editor} busyRef={busyRef} onDone={() => onClose(true)} beschrijving={beschrijving} onGeweigerd={onGeweigerd} />}
      <EditorContent editor={editor} />
    </div>
  )
}

function Toolbar({ editor, busyRef, onDone, beschrijving, onGeweigerd }: { editor: Editor; busyRef: React.MutableRefObject<boolean>; onDone: () => void; beschrijving?: string; onGeweigerd: (geweigerd: boolean) => void }) {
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
        if (r.ok && fitsInPlan(planBytes(), jsonBytes(r.src))) {
          onGeweigerd(false)
          return editor.chain().focus().setImage({ src: r.src }).run()
        }
        // De focus blijft in de editor: een melding met focus laat de editor sluiten (blur) en dan is
        // het veld waaraan de melding hoort verdwenen. De fout (role=alert) wordt meteen
        // aangekondigd (WCAG 4.1.3), hangt als beschrijving aan het veld en de knop (3.3.1), en
        // Alt+Shift+M brengt je naar de melding.
        editor.commands.focus()
        notify({ tone: 'error', id: AFBEELDING_MELDING_ID, text: r.ok ? textImageTooLarge() : r.message })
        onGeweigerd(true)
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
    const text = window.prompt(t('richText.qrPrompt'))?.trim()
    busyRef.current = false
    if (!text) return editor.commands.focus()
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    editor.chain().focus().setImage({ src: qr.createDataURL(6, 4), alt: qrAlt(text) }).run()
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
      <Tb title={t('richText.afbeeldingInvoegen')} onClick={() => insertImage()} describedBy={beschrijving}>{t('richText.afbeelding')}</Tb>
      <Tb title={t('richText.qrCodeInvoegen')} onClick={() => insertQr()}>{t('richText.qrCode')}</Tb>
      <span className="tb-fill" />
      <Tb title={t('richText.klaarMetBewerkenEsc')} onClick={onDone}>{t('richText.klaar')}</Tb>
    </div>
  )
}

function Tb({ title, onClick, active = false, describedBy, children }: { title: string; onClick: () => void; active?: boolean; describedBy?: string; children: React.ReactNode }) {
  return (
    <Button
      variant="bare"
      className={`tb ${active ? 'on' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      aria-describedby={describedBy}
      onMouseDown={(e) => e.preventDefault() /* keep focus in the editor */}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

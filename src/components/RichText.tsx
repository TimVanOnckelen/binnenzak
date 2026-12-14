import { useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { Image } from '@tiptap/extension-image'
import qrcode from 'qrcode-generator'
import { isEmptyHtml } from '../model'
import { sanitizeHtml } from '../sanitize'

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
  const enterRef = useRef(onEnterAtEnd)
  useEffect(() => {
    enterRef.current = onEnterAtEnd
  }, [onEnterAtEnd])

  const editor = useEditor({
    extensions: [
      StarterKit,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Image.configure({ allowBase64: true }),
    ],
    // Sanitize before tiptap parses it: its schema drops event handlers, but the Image
    // extension would keep an external src (privacy leak).
    content: sanitizeHtml(value),
    autofocus: 'end',
    editorProps: {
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
      const reader = new FileReader()
      reader.onload = () => editor.chain().focus().setImage({ src: reader.result as string }).run()
      reader.readAsDataURL(file)
    }
    input.oncancel = () => {
      busyRef.current = false
      editor.commands.focus()
    }
    input.click()
  }

  const insertQr = () => {
    busyRef.current = true
    const text = window.prompt('Tekst of internetadres voor de QR-code:')?.trim()
    busyRef.current = false
    if (!text) return editor.commands.focus()
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    editor.chain().focus().setImage({ src: qr.createDataURL(6, 4), alt: `QR-code: ${text}` }).run()
  }

  return (
    <div className="rt-toolbar" role="toolbar" aria-label="Opmaak">
      <Tb title={'Vet (Ctrl+B)'} onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')}><b>B</b></Tb>
      <Tb title={'Cursief (Ctrl+I)'} onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')}><i>I</i></Tb>
      <Tb title={'Opsomming'} onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')}>• Lijst</Tb>
      <Tb title={'Genummerde lijst'} onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')}>1. Lijst</Tb>
      <span className="tb-sep" />
      <Tb title={'Tabel invoegen'} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()}>Tabel</Tb>
      {editor.isActive('table') && <Tb title={'Rij toevoegen'} onClick={() => editor.chain().focus().addRowAfter().run()}>+ rij</Tb>}
      {editor.isActive('table') && <Tb title={'Kolom toevoegen'} onClick={() => editor.chain().focus().addColumnAfter().run()}>+ kolom</Tb>}
      {editor.isActive('table') && <Tb title={'Tabel verwijderen'} onClick={() => editor.chain().focus().deleteTable().run()}>Tabel weg</Tb>}
      <Tb title={'Afbeelding invoegen'} onClick={() => insertImage()}>Afbeelding</Tb>
      <Tb title={'QR-code invoegen'} onClick={() => insertQr()}>QR-code</Tb>
      <span className="tb-fill" />
      <Tb title={'Klaar met bewerken (Esc)'} onClick={onDone}>Klaar</Tb>
    </div>
  )
}

function Tb({ title, onClick, active = false, children }: { title: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={`tb ${active ? 'on' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault() /* keep focus in the editor */}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

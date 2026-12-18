/*
 * De editor voor één item (#180, spec §2.3): een beperkte versie van de tiptap-editor van
 * Gezinsplan met alleen alinea, harde regelbreuk, vet, cursief, één niveau opsomming en undo.
 *
 * Wat hier bewaakt wordt:
 * - Geplakte tekst (ook uit Word) gaat vóór het parsen door de sanitizer van profiel `beperkt`
 *   (createRichTextEditorProps): scripts, stijlen en afbeeldingen komen er niet in, de tekst blijft.
 * - De editor kapt nooit stil af: een wijziging die het item boven 300 zichtbare tekens of 600
 *   tekens HTML zou brengen, wordt geweigerd, met een melding.
 * - Alles is met het toetsenbord te bedienen: Ctrl/Cmd+B en I, de knoppen, Escape sluit.
 * De teller is voor het oog; schermlezers krijgen alleen een melding bij het overschrijden van 250 en 300.
 */
import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import type { EditorView } from '@tiptap/pm/view'
import { Button } from '@binnenzak/ui'
import { beperkteExtensies, createRichTextEditorProps, sanitizeHtml } from '@binnenzak/richtext'
import { EDITOR_LIMITS } from '../format/types'
import { bandVan, hernoemOpmaak, itemHtml, limietExtensie, zichtbaar } from './itemLimiet'
import { t } from '../i18n'

const basisPlakProps = createRichTextEditorProps({ profile: 'beperkt' })
const plakProps = {
  ...basisPlakProps,
  transformPastedHTML: (html: string, view: EditorView) => basisPlakProps.transformPastedHTML!(hernoemOpmaak(html), view),
}

interface Props {
  value: string
  onChange: (html: string) => void
  /** Escape, "Klaar" of een klik erbuiten (`opBlur`: dan gaat de focus niet terug naar het item). */
  onDone: (opBlur?: boolean) => void
  /** Een wijziging werd geweigerd omdat het item te lang zou worden. */
  onRefused: (paste: boolean) => void
  /** Zichtbare naam van dit item voor schermlezers, bv. "Wat helpt, item 2". */
  label: string
}

export function ItemEditor({ value, onChange, onDone, onRefused, label }: Props) {
  // Een vast object dat de extensie en de handlers delen; het wordt na elke render bijgewerkt, zodat
  // de editor (die maar één keer gemaakt wordt) altijd de nieuwste functies aanroept.
  const [h] = useState(() => ({ onRefused, onChange, onDone }))
  useEffect(() => {
    Object.assign(h, { onRefused, onChange, onDone })
  }, [h, onRefused, onChange, onDone])
  const [extensions] = useState(() => [...beperkteExtensies, limietExtensie(h)])

  const editor = useEditor({
    extensions,
    // Tiptap voegt zijn basis-CSS als <style> toe; de CSP blokkeert dat. De regels staan in app.css.
    injectCSS: false,
    content: sanitizeHtml(value, 'beperkt'),
    autofocus: 'end',
    editorProps: {
      ...plakProps,
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': label },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          h.onDone()
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor: e }) => h.onChange(itemHtml(e)),
  })

  // Ongedaan maken of opnieuw doen in de app (#178) verandert `value` terwijl deze editor open
  // staat. Zonder dit toont de editor nog de oude tekst, en de volgende toets zou het ongedaan
  // maken stil terugdraaien. Na gewoon typen is `value` al gelijk aan de editor: dan gebeurt er
  // niets. De eerste waarde is de beginwaarde van de editor zelf (en zijn cursor aan het einde).
  const vorige = useRef(value)
  useEffect(() => {
    if (vorige.current === value) return
    vorige.current = value
    if (!editor || editor.isDestroyed || itemHtml(editor) === value) return
    editor.commands.setContent(sanitizeHtml(value, 'beperkt'), { emitUpdate: false })
  }, [editor, value])

  const [, force] = useState(0)
  useEffect(() => {
    if (!editor) return
    const rerender = () => force((n) => n + 1)
    editor.on('transaction', rerender)
    return () => {
      editor.off('transaction', rerender)
    }
  }, [editor])

  const aantal = editor ? zichtbaar(editor.state.doc) : 0
  const band = bandVan(aantal)
  // Alleen bij een wissel van band verandert de tekst van de live-regio: niet bij elke toets.
  const livetekst = band === 'vol' ? t('editor.tellerVol', { max: EDITOR_LIMITS.itemZichtbaar }) : band === 'bijna' ? t('editor.tellerBijna', { max: EDITOR_LIMITS.itemZichtbaar }) : ''

  return (
    <div
      className="item-editing"
      onBlur={(e) => {
        // Klik of Tab erbuiten = klaar. Niet als het venster zelf de focus verliest (naar een ander tabblad).
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
        if (!document.hasFocus()) return
        h.onDone(true)
      }}
    >
      {editor && (
        <div className="rt-toolbar" role="group" aria-label={t('editor.opmaak')}>
          <Tb titel={t('editor.vet')} actief={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></Tb>
          <Tb titel={t('editor.cursief')} actief={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></Tb>
          <Tb titel={t('editor.opsomming')} actief={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}>{t('editor.opsommingKort')}</Tb>
          <Tb titel={t('editor.ongedaan')} onClick={() => editor.chain().focus().undo().run()} uit={!editor.can().undo()}>{t('editor.ongedaanKort')}</Tb>
          <span className="tb-fill" />
          <Tb titel={t('editor.klaar')} onClick={() => onDone()}>{t('editor.klaarKort')}</Tb>
        </div>
      )}
      <EditorContent editor={editor} />
      {band !== 'ruim' && (
        <p className="item-teller" aria-hidden="true">{t('editor.teller', { n: aantal, max: EDITOR_LIMITS.itemZichtbaar })}</p>
      )}
      <p className="sr-only" role="status" aria-live="polite">{livetekst}</p>
    </div>
  )
}

function Tb({ titel, actief, uit = false, onClick, children }: { titel: string; actief?: boolean; uit?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      variant="bare"
      className={actief ? 'tb on' : 'tb'}
      title={titel}
      aria-label={titel}
      aria-pressed={actief}
      disabled={uit}
      // De focus blijft in de editor bij een klik; met het toetsenbord werkt de knop gewoon.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

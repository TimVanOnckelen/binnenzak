/*
 * Hulpfuncties van de item-editor (#180) die geen component zijn: de limiet van een item als
 * tiptap-extensie, de opmaak bij plakken en de HTML zoals het plan hem bewaart.
 */
import { Extension, getHTMLFromFragment, type Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { sanitizeHtml } from '@binnenzak/richtext'
import { EDITOR_LIMITS, SCHEMA_LIMITS } from '../format/types'
import { TELLER_VANAF } from './planEdit'

export const lengte = (s: string) => Array.from(s).length

/** Zichtbare tekens zoals spec §3.3.1: tekst zonder grenzen tussen blokken en zonder <br>. */
export const zichtbaar = (doc: PMNode) => lengte(doc.textBetween(0, doc.content.size, '', '').normalize('NFC'))

/** De HTML zoals de editor hem bewaart: een leeg item is '' en geen `<p></p>`. */
export function itemHtml(editor: Editor): string {
  if (editor.isEmpty) return ''
  return sanitizeHtml(editor.getHTML(), 'beperkt')
}

/**
 * Word en veel websites plakken vet en cursief als <b> en <i>. De sanitizer van profiel `beperkt`
 * kent alleen <strong> en <em> en zou de opmaak laten vallen; hier worden ze eerst hernoemd, zodat
 * "vet en cursief blijven" (spec §2.3). Een <template> is inert: er wordt niets geladen of uitgevoerd.
 */
export function hernoemOpmaak(html: string): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  for (const [van, naar] of [['b', 'strong'], ['i', 'em']] as const) {
    for (const el of Array.from(tpl.content.querySelectorAll(van))) {
      const nieuw = document.createElement(naar)
      nieuw.append(...Array.from(el.childNodes))
      el.replaceWith(nieuw)
    }
  }
  return tpl.innerHTML
}

export type Band = 'ruim' | 'bijna' | 'vol'
export const bandVan = (n: number): Band => (n >= EDITOR_LIMITS.itemZichtbaar ? 'vol' : n > TELLER_VANAF ? 'bijna' : 'ruim')

/** Waar een geweigerde wijziging gemeld wordt. Een object, zodat de editor het later kan bijwerken. */
export interface Weigering {
  onRefused: (paste: boolean) => void
}

/**
 * Weigert elke wijziging die het item boven 300 zichtbare tekens of 600 tekens HTML brengt. Een item
 * dat er al boven zit (uit een bestand van buiten de app) mag wel korter worden. De editor kapt
 * nooit stil af (spec §2.3).
 */
export const limietExtensie = (weigering: Weigering) =>
  Extension.create({
    name: 'itemLimiet',
    addProseMirrorPlugins() {
      const schema = this.editor.schema
      const htmlLengte = (doc: PMNode) => lengte(getHTMLFromFragment(doc.content, schema))
      return [
        new Plugin({
          key: new PluginKey('itemLimiet'),
          filterTransaction(tr, state) {
            if (!tr.docChanged) return true
            const vNieuw = zichtbaar(tr.doc)
            const hNieuw = htmlLengte(tr.doc)
            const groeit = vNieuw > zichtbaar(state.doc) || hNieuw > htmlLengte(state.doc)
            const past = vNieuw <= EDITOR_LIMITS.itemZichtbaar && hNieuw <= SCHEMA_LIMITS.itemHtml
            if (!groeit || past) return true
            const paste = tr.getMeta('uiEvent') === 'paste'
            // Niet midden in de transactie een state wijzigen: pas daarna melden.
            queueMicrotask(() => weigering.onRefused(paste))
            return false
          },
        }),
      ]
    },
  })

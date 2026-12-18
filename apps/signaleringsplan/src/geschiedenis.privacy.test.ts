import { describe, expect, it } from 'vitest'
import { createFileConnector } from '@binnenzak/connectors'
import { allowedSummaries, historyOf, commentsOf } from './collab'
import type { EditInfo } from './collab'
import {
  addContact,
  addFase,
  addItem,
  moveFase,
  moveItem,
  removeContact,
  removeFase,
  removeItem,
  renameFase,
  setContactTekst,
  setContactTelefoon,
  setItemHtml,
  setKopTekst,
  setOmschrijving,
} from './edit/planEdit'
import { toonNaam } from './edit/toonTeksten'
import type { SignaleringsplanPayload } from './format/types'
import { ALLE_MARKERINGEN, M, metMarkeringen, testSession, uuid } from './test/markeerplan'
import { safariWindow } from './test/fakeFiles'

/*
 * #178, acceptatiecriterium 2 (spec §5.1, §11.4 punt 4): een geschiedenisregel bevat nooit de
 * naam van een contactpersoon of tekst uit het plan. Elke editoractie gaat door de sessie met
 * dezelfde soort als de editor meegeeft (PlanEditor.tsx en ContactenEditor.tsx; de soorten zelf
 * bewaakt PlanEditor.soort.test.tsx), en elke opmerking-actie ook.
 */

/** Doet elke actie met een eigen auteur, zodat er per actie een regel komt (geen samenvoeging). */
function allesDoen() {
  const { session, setNow } = testSession(createFileConnector({ window: safariWindow().window }))
  let tijd = Date.parse('2026-12-18T09:00:00Z')
  let auteur = 0
  const stap = (plan: (p: SignaleringsplanPayload) => SignaleringsplanPayload, change: EditInfo) => {
    tijd += 60_000
    setNow(tijd)
    session.setAuthor(`${M.auteur}-${++auteur}`)
    session.update(plan(session.snapshot().doc!.plan), change)
  }
  session.newPlan()
  stap(metMarkeringen, { soort: 'bewerkt' })
  const plan = () => session.snapshot().doc!.plan
  const f0 = () => plan().fasen[0]!
  const item0 = () => f0().signalen[0]!
  const c0 = () => plan().contacten[0]!

  // Kop
  stap((p) => setKopTekst(p, 'voornaam', `${M.voornaam}2`), { soort: 'bewerkt', key: 'kop.voornaam' })
  stap((p) => setKopTekst(p, 'achternaam', `${M.achternaam}2`), { soort: 'bewerkt', key: 'kop.achternaam' })
  // Fasen
  stap((p) => addFase(p, uuid(), toonNaam), { soort: 'faseToegevoegd' })
  stap((p) => renameFase(p, f0().id, `${M.faseNaam}2`), { soort: 'bewerkt', key: 'fase.naam' })
  stap((p) => setOmschrijving(p, f0().id, `${M.omschrijving}2`), { soort: 'bewerkt', key: 'fase.omschrijving' })
  stap((p) => moveFase(p, f0().id, 1), { soort: 'bewerkt' })
  stap((p) => moveFase(p, p.fasen[1]!.id, -1), { soort: 'bewerkt' })
  stap((p) => removeFase(p, p.fasen[p.fasen.length - 1]!.id), { soort: 'faseVerwijderd' })
  // Items
  const nieuwItem = uuid()
  stap((p) => addItem(p, f0().id, 'triggers', nieuwItem), { soort: 'bewerkt' })
  stap((p) => setItemHtml(p, f0().id, 'triggers', nieuwItem, `<p>${M.itemNieuw}</p>`), { soort: 'bewerkt', key: `item.${nieuwItem}` })
  const opmaakVoor = historyOf(session.snapshot().doc!.meta).length
  // Alleen de opmaak: dezelfde tekst, nu vet. Ook dat is "Plan bewerkt" (§5.1).
  stap((p) => setItemHtml(p, f0().id, 'signalen', item0().id, `<p><strong>${M.item} ${M.item}</strong></p>`), { soort: 'bewerkt', key: 'opmaak' })
  const opmaakRegel = historyOf(session.snapshot().doc!.meta).slice(opmaakVoor)
  stap((p) => moveItem(p, f0().id, 'signalen', item0().id, 1), { soort: 'bewerkt' })
  stap((p) => moveItem(p, f0().id, 'signalen', f0().signalen[1]!.id, -1), { soort: 'bewerkt' })
  stap((p) => removeItem(p, f0().id, 'triggers', nieuwItem), { soort: 'bewerkt' })
  // Contactpersonen
  const nieuwContact = uuid()
  stap((p) => addContact(p, nieuwContact), { soort: 'contact' })
  stap((p) => setContactTekst(p, nieuwContact, 'naam', `${M.contactNaam}2`), { soort: 'contact', key: 'contact.naam' })
  stap((p) => setContactTelefoon(p, c0().id, '+32 000 65 43 21'), { soort: 'contact', key: 'contact.telefoon' })
  stap((p) => setContactTekst(p, c0().id, 'wanneer', `${M.wanneer}2`), { soort: 'contact', key: 'contact.wanneer' })
  stap((p) => removeContact(p, nieuwContact), { soort: 'contact' })
  // Opmerkingen
  session.addComment(item0().id, `${M.opmerking} over ${M.contactNaam}`)
  const id = commentsOf(session.snapshot().doc!.meta)[0]!.id
  session.resolveComment(id, true)
  session.resolveComment(id, false)
  session.deleteComment(id)
  return { session, opmaakRegel, stap }
}

describe('geschiedenisregels zonder inhoud (§5.1, §11.4 punt 4)', () => {
  it('elke regel heeft een toegelaten zin en geen markeertekst, na elke editor- en opmerking-actie', () => {
    const { session } = allesDoen()
    const history = historyOf(session.snapshot().doc!.meta)
    const toegelaten = allowedSummaries()
    expect(history.length).toBeGreaterThan(20)
    for (const e of history) {
      expect(Object.keys(e).sort()).toEqual(['at', 'by', 'summary'])
      expect(toegelaten.has(e.summary), e.summary).toBe(true)
    }
    const summaries = JSON.stringify(history.map((e) => e.summary))
    for (const m of ALLE_MARKERINGEN) expect(summaries).not.toContain(m)
    // In de hele geschiedenis staat alleen de naam van de begeleider die zelf typte (`by`), nooit inhoud.
    const zonderAuteur = JSON.stringify(history.map((e) => ({ ...e, by: null })))
    for (const m of ALLE_MARKERINGEN.filter((m) => !M.auteur.includes(m) && m !== 'MARKEER')) expect(zonderAuteur).not.toContain(m)
    // Alle soorten komen voor.
    expect(new Set(history.map((e) => e.summary))).toEqual(toegelaten)
  })

  it('een wijziging van alleen de opmaak geeft "Plan bewerkt"', () => {
    const { opmaakRegel } = allesDoen()
    expect(opmaakRegel.map((e) => e.summary)).toEqual(['Plan bewerkt'])
  })

  it('een wissel van weergave geeft geen regel en verlengt er geen, maar is wel een undo-stap', () => {
    const { session } = allesDoen()
    const voor = historyOf(session.snapshot().doc!.meta)
    const plan = session.snapshot().doc!.plan
    session.update({ ...plan, view: 'leesversie' }, { soort: 'weergave' })
    expect(session.snapshot().doc!.plan.view).toBe('leesversie')
    expect(historyOf(session.snapshot().doc!.meta)).toEqual(voor)
    session.undo()
    expect(session.snapshot().doc!.plan).toBe(plan)
  })

  it('een onbekende soort (cast of JS) wordt "Plan bewerkt", nooit vrije tekst', () => {
    const { session } = allesDoen()
    const plan = session.snapshot().doc!.plan
    session.update(setKopTekst(plan, 'voornaam', 'x'), { soort: M.contactNaam } as unknown as EditInfo)
    const laatste = historyOf(session.snapshot().doc!.meta).at(-1)!
    expect(laatste.summary).toBe('Plan bewerkt')
  })
})

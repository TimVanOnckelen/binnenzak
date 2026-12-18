/*
 * De editor voor de plankop en de fasen (#180, spec §2) als matrix (#222, B-70): de fasen zijn rijen,
 * de vier lijsten en "Wie bellen" zijn kolommen, een item typ je in zijn cel. Op een smal scherm is
 * elke fase een kaart die open en dicht klapt.
 *
 * Slepen met muis, pen en touch (sleep.ts) is er bovenop, nooit in de plaats van het toetsenbord
 * (WCAG 2.5.7): elk item heeft "Verplaatsen" (een menu met elke cel als bestemming) en "Omhoog" en
 * "Omlaag"; een fase heeft "Omhoog" en "Omlaag". Het scherm toont waar een sleep landt.
 * Fasen zijn toe te voegen, te hernoemen, te herordenen (met knoppen) en te verwijderen, met minstens
 * één fase en hoogstens 6 (B-62, B-66, spec §2.2). Elke fase is herkenbaar aan naam, pictogram, rand en
 * patroon, niet alleen aan kleur (spec §7.1).
 *
 * In alleen-lezen (een plan van een nieuwere versie) zijn alle velden en knoppen uitgeschakeld en
 * zegt een tekst waarom. Items worden als gesaneerde HTML getoond (profiel `beperkt`, geen
 * attributen); alle andere inhoud is React-tekst (spec §10 punt 1).
 */
import { useId, useRef, useState } from 'react'
import { heeftTekstselectie, useSleep, type Sleep, type SleepActief, type SleepDoel } from './sleep'
import { Button, ConfirmDialog, TextField, useNotice } from '@binnenzak/ui'
import { randomId } from '@binnenzak/core'
import { sanitizeHtml } from '@binnenzak/richtext'
import { LIJSTEN, SCHEMA_LIMITS, TONEN, type Fase, type Toon, type Item, type Lijst, type SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import type { EditInfo } from '../collab'
import { ContactenEditor } from './ContactenEditor'
import { ItemEditor } from './ItemEditor'
import { ToonIcoon } from './toon'
import { toonNaam, toonVorm } from './toonTeksten'
import {
  addFase,
  addItem,
  evaluatieVoorbij,
  faseNaamFout,
  kanFaseToevoegen,
  kanFaseVerwijderen,
  kanItemToevoegen,
  moveFase,
  moveFaseNaar,
  moveItem,
  moveItemNaar,
  removeFase,
  removeItem,
  renameFase,
  setItemHtml,
  setToon,
  setKopDatum,
  setKopTekst,
  setOmschrijving,
  type NaamFout,
} from './planEdit'

const LIJST_TEKST: Record<Lijst, string> = {
  signalen: 'editor.lijst.signalen',
  doen: 'editor.lijst.doen',
  nietDoen: 'editor.lijst.nietDoen',
  triggers: 'editor.lijst.triggers',
}

const NAAM_FOUT: Record<NaamFout, string> = {
  leeg: 'editor.naamLeeg',
  teLang: 'editor.naamTeLang',
  besturing: 'editor.naamBesturing',
}

interface Props {
  plan: SignaleringsplanPayload
  readOnly: boolean
  /**
   * Het gewijzigde plan, met wat er gebeurde: de soort bepaalt de vaste zin in de geschiedenis
   * (spec §5.1, nooit inhoud), `key` het veld voor het samenvoegen van undo-stappen bij typen.
   */
  onChange: (plan: SignaleringsplanPayload, change: EditInfo) => void
  /** Voor de test: vandaag als JJJJ-MM-DD. */
  vandaag?: string
  shared?: boolean
  bewaardTeller?: number
}

const lokaleDatum = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function PlanEditor({ plan, readOnly, onChange, vandaag = lokaleDatum(new Date()), shared, bewaardTeller }: Props) {
  const uitlegId = useId()
  const { kop } = plan
  const { notify } = useNotice()
  const toevoegRef = useRef<HTMLButtonElement>(null)
  const kanBij = kanFaseToevoegen(plan)
  const voegFaseToe = () => {
    if (!kanBij) return
    const id = randomId()
    onChange(addFase(plan, id, toonNaam), { soort: 'faseToegevoegd' })
    notify({ id: 'fase-toegevoegd', tone: 'info', text: t('editor.faseToegevoegd', { n: plan.fasen.length + 1 }) })
    // De nieuwe fase krijgt de focus op haar kop (WCAG 2.4.3).
    setTimeout(() => document.getElementById(`fase-${id}`)?.focus(), 0)
  }
  const plaatsItem = (itemId: string, faseId: string, lijst: Lijst, index: number) => {
    const nieuw = moveItemNaar(plan, itemId, faseId, lijst, index)
    const nummer = plan.fasen.findIndex((f) => f.id === faseId) + 1
    if (nieuw === plan) {
      // Alleen een volle doellijst weigert; dezelfde plek is geen fout.
      const doel = plan.fasen[nummer - 1]
      const zelfde = doel?.[lijst].some((i) => i.id === itemId)
      if (doel && !zelfde && !kanItemToevoegen(doel, lijst)) notify({ id: 'sleep-vol', tone: 'warning', text: t('editor.sleepVol', { lijst: t(LIJST_TEKST[lijst]) }) })
      return
    }
    onChange(nieuw, { soort: 'bewerkt' })
    const fase = nieuw.fasen[nummer - 1]!
    const plek = fase[lijst].findIndex((i) => i.id === itemId) + 1
    notify({ id: 'item-geland', tone: 'info', text: t('editor.itemGeland', { fase: t('editor.faseTitel', { n: nummer, naam: fase.naam }), lijst: t(LIJST_TEKST[lijst]), naar: plek, totaal: fase[lijst].length }) })
    // Het item staat nu in een andere cel: de focus mee verhuizen (WCAG 2.4.3).
    // Staat de doelfase ingeklapt, dan is het handvat verborgen en doet focus() niets: dan op de
    // kop van die fase (WCAG 2.4.3, 2.4.7).
    setTimeout(() => {
      const handvat = document.getElementById(`item-${itemId}`)
      const zichtbaar = handvat !== null && handvat.closest('[hidden]') === null
      ;(zichtbaar ? handvat : document.getElementById(`fase-${faseId}`))?.focus()
    }, 0)
  }
  const naSleep = (actief: SleepActief, doel: SleepDoel) => {
    if (actief.soort === 'item' && doel.soort === 'item') {
      plaatsItem(actief.id, doel.faseId, doel.lijst, doel.index)
    } else if (actief.soort === 'fase' && doel.soort === 'fase') {
      const van = plan.fasen.findIndex((f) => f.id === actief.id)
      const naar = doel.positie > van ? doel.positie - 1 : doel.positie
      const nieuw = moveFaseNaar(plan, actief.id, naar)
      if (nieuw === plan) return
      onChange(nieuw, { soort: 'bewerkt' })
      notify({ id: 'fase-verplaatst', tone: 'info', text: t('editor.faseVerplaatst', { van: van + 1, naar: naar + 1, totaal: plan.fasen.length }) })
    }
  }
  const sleep = useSleep({ uitgeschakeld: readOnly, onDrop: naSleep })
  const naVerwijderen = () => {
    // De fase is weg: de focus naar 'Fase toevoegen', niet naar <body>.
    toevoegRef.current?.focus()
    setTimeout(() => toevoegRef.current?.focus(), 0)
  }
  return (
    <div className="plan-editor">
      {readOnly && (
        <p className="editor-alleenlezen" id={uitlegId} role="note">{t('editor.alleenLezen')}</p>
      )}
      <section aria-labelledby="kop-titel" className="editor-kaart">
        <h2 id="kop-titel">{t('editor.kopTitel')}</h2>
        <div className="editor-velden">
          <TextField
            label={t('editor.voornaam')}
            hint={t('editor.voornaamHint')}
            autoComplete="off"
            maxLength={SCHEMA_LIMITS.voornaam}
            disabled={readOnly}
            value={kop.voornaam}
            onChange={(e) => onChange(setKopTekst(plan, 'voornaam', e.target.value), { soort: 'bewerkt', key: 'kop.voornaam' })}
          />
          <TextField
            label={t('editor.achternaam')}
            autoComplete="off"
            maxLength={SCHEMA_LIMITS.achternaam}
            disabled={readOnly}
            value={kop.achternaam ?? ''}
            onChange={(e) => onChange(setKopTekst(plan, 'achternaam', e.target.value), { soort: 'bewerkt', key: 'kop.achternaam' })}
          />
          <TextField
            label={t('editor.opgesteldOp')}
            type="date"
            autoComplete="off"
            disabled={readOnly}
            value={kop.opgesteldOp ?? ''}
            onChange={(e) => onChange(setKopDatum(plan, 'opgesteldOp', e.target.value), { soort: 'bewerkt', key: 'kop.opgesteldOp' })}
          />
          <TextField
            label={t('editor.evaluatieOp')}
            type="date"
            autoComplete="off"
            disabled={readOnly}
            value={kop.evaluatieOp ?? ''}
            error={evaluatieVoorbij(kop.evaluatieOp, vandaag) ? t('editor.evaluatieVoorbij') : undefined}
            onChange={(e) => onChange(setKopDatum(plan, 'evaluatieOp', e.target.value), { soort: 'bewerkt', key: 'kop.evaluatieOp' })}
          />
          <TextField
            label={t('editor.opgesteldDoor')}
            autoComplete="off"
            maxLength={SCHEMA_LIMITS.opgesteldDoor}
            disabled={readOnly}
            value={kop.opgesteldDoor ?? ''}
            onChange={(e) => onChange(setKopTekst(plan, 'opgesteldDoor', e.target.value), { soort: 'bewerkt', key: 'kop.opgesteldDoor' })}
          />
        </div>
      </section>
      <div className={sleep.actief ? 'matrix matrix-slepend' : 'matrix'}>
        <div className="matrix-kop" aria-hidden="true">
          <span />
          {LIJSTEN.map((l) => <span key={l}>{t(LIJST_TEKST[l])}</span>)}
          <span>{t('editor.bellen')}</span>
        </div>
        {plan.fasen.map((fase, index) => (
          <FaseEditor key={fase.id} fase={fase} nummer={index + 1} plan={plan} readOnly={readOnly} onChange={onChange} onVerwijderd={naVerwijderen} sleep={sleep} plaatsItem={plaatsItem} />
        ))}
      </div>
      <div className="fase-toevoegen">
        <Button
          ref={toevoegRef}
          disabled={readOnly}
          aria-disabled={!kanBij}
          aria-describedby={kanBij ? undefined : 'fase-toevoegen-vol'}
          onClick={voegFaseToe}
        >
          {t('editor.faseToevoegen')}
        </Button>
        {!kanBij && <p id="fase-toevoegen-vol" className="editor-hint">{t('editor.faseToevoegenVol')}</p>}
      </div>
      <ContactenEditor plan={plan} readOnly={readOnly} onChange={onChange} shared={shared} bewaardTeller={bewaardTeller} />
    </div>
  )
}

interface Plaats {
  sleep: Sleep
  plaatsItem: (itemId: string, faseId: string, lijst: Lijst, index: number) => void
}

function FaseEditor({ fase, nummer, plan, readOnly, onChange, onVerwijderd, sleep, plaatsItem }: { fase: Fase; nummer: number; plan: SignaleringsplanPayload; readOnly: boolean; onChange: (p: SignaleringsplanPayload, change: EditInfo) => void; onVerwijderd: () => void } & Plaats) {
  const [open, setOpen] = useState(true)
  const cellenId = `cellen-${fase.id}`
  const sleepDoel = sleep.actief?.soort === 'fase' && sleep.doel?.soort === 'fase' ? sleep.doel.positie : null
  const rijDoel = sleepDoel === null ? '' : sleepDoel === nummer - 1 ? ' fase-drop-boven' : sleepDoel === plan.fasen.length && nummer === plan.fasen.length ? ' fase-drop-onder' : ''
  const bellen = plan.contacten.filter((c) => c.faseIds.includes(fase.id))
  // Het concept van de naam: een ongeldige naam (leeg, te lang) komt nooit in het plan, maar de
  // begeleider ziet wat ze typt en waarom het niet kan (WCAG 3.3.1).
  const [concept, setConcept] = useState<string | null>(null)
  const naam = concept ?? fase.naam
  const fout = concept === null ? null : faseNaamFout(concept)
  const titelId = `fase-${fase.id}`
  const toonId = `toon-${fase.id}`
  const totaal = plan.fasen.length
  const kanWeg = kanFaseVerwijderen(plan)
  const dubbel = plan.fasen.some((f) => f.id !== fase.id && f.toon === fase.toon)
  const [bevestig, setBevestig] = useState(false)
  const omhoogRef = useRef<HTMLButtonElement>(null)
  const omlaagRef = useRef<HTMLButtonElement>(null)
  const { notify } = useNotice()
  const titel = t('editor.faseTitel', { n: nummer, naam: fase.naam })
  const verplaats = (richting: -1 | 1) => {
    const naar = nummer - 1 + richting
    // Grensknoppen zijn aria-disabled en blijven focusbaar: een klik doet dan niets.
    if (naar < 0 || naar >= totaal) return
    onChange(moveFase(plan, fase.id, richting), { soort: 'bewerkt' })
    notify({ id: 'fase-verplaatst', tone: 'info', text: t('editor.faseVerplaatst', { van: nummer, naar: naar + 1, totaal }) })
    // De fase verhuist in de DOM: de focus expliciet op dezelfde knop houden (WCAG 2.4.3).
    queueMicrotask(() => setTimeout(() => (richting === -1 ? omhoogRef : omlaagRef).current?.focus(), 0))
  }
  return (
    <section aria-labelledby={titelId} data-fase-rij={fase.id} className={`editor-kaart fase-kaart fase-${fase.toon}${open ? '' : ' fase-dicht'}${sleep.actief?.id === fase.id ? ' sleept' : ''}${rijDoel}`}>
      <div className="fase-zijde">
      <div className="fase-band" aria-hidden="true" />
      <div className="fase-kop">
        {/* Alleen voor wie een aanwijzer heeft; met het toetsenbord zijn er Omhoog en Omlaag. */}
        <span className="sleep-handvat sleep-handvat-fase" aria-hidden="true" {...(readOnly ? {} : sleep.handvat('fase', fase.id))}>⠿</span>
        <Button
          className="btn-klein fase-toggle"
          aria-expanded={open}
          aria-controls={cellenId}
          aria-label={`${open ? t('editor.faseInklappen') : t('editor.faseUitklappen')}: ${titel}`}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? '−' : '+'}
        </Button>
        <ToonIcoon toon={fase.toon} />
        <h2 id={titelId} tabIndex={-1}>{titel}</h2>
        <span className="fase-toonnaam">{toonNaam(fase.toon)}, {toonVorm(fase.toon)}</span>
      </div>
      <div className="fase-acties" role="group" aria-label={titel}>
        <Button ref={omhoogRef} className="btn-klein" disabled={readOnly} aria-disabled={nummer === 1} aria-label={`${t('editor.omhoog')}: ${titel}`} onClick={() => verplaats(-1)}>
          {t('editor.omhoog')}
        </Button>
        <Button ref={omlaagRef} className="btn-klein" disabled={readOnly} aria-disabled={nummer === totaal} aria-label={`${t('editor.omlaag')}: ${titel}`} onClick={() => verplaats(1)}>
          {t('editor.omlaag')}
        </Button>
        <Button
          variant="danger"
          className="btn-klein"
          disabled={readOnly}
          aria-disabled={!kanWeg}
          aria-describedby={kanWeg ? undefined : `${titelId}-laatste`}
          aria-label={`${t('editor.faseVerwijderen')}: ${titel}`}
          onClick={() => kanWeg && setBevestig(true)}
        >
          {t('editor.faseVerwijderen')}
        </Button>
      </div>
      {!kanWeg && <p id={`${titelId}-laatste`} className="editor-hint">{t('editor.faseLaatste')}</p>}
      <ConfirmDialog
        open={bevestig}
        texts={{ title: t('editor.faseVerwijderBevestiging'), confirm: t('editor.faseVerwijderen'), cancel: t('editor.annuleren') }}
        onCancel={() => setBevestig(false)}
        onConfirm={() => {
          setBevestig(false)
          onChange(removeFase(plan, fase.id), { soort: 'faseVerwijderd' })
          notify({ tone: 'info', text: t('editor.faseVerwijderd', { n: nummer }) })
          onVerwijderd()
        }}
      />
      <div className="editor-velden">
        <TextField
          label={t('editor.faseNaam')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.faseNaam}
          disabled={readOnly}
          value={naam}
          error={fout ? t(NAAM_FOUT[fout]) : undefined}
          onChange={(e) => {
            const waarde = e.target.value
            setConcept(waarde)
            if (faseNaamFout(waarde) === null) onChange(renameFase(plan, fase.id, waarde), { soort: 'bewerkt', key: `fase.${fase.id}.naam` })
          }}
          onBlur={() => setConcept(null)}
        />
        <TextField
          label={t('editor.omschrijving')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.omschrijving}
          disabled={readOnly}
          value={fase.omschrijving ?? ''}
          onChange={(e) => onChange(setOmschrijving(plan, fase.id, e.target.value), { soort: 'bewerkt', key: `fase.${fase.id}.omschrijving` })}
        />
        <div className="field">
          <label className="field-label" htmlFor={toonId}>{t('editor.toonLabel')}</label>
          <select
            id={toonId}
            className="field-input"
            disabled={readOnly}
            value={fase.toon}
            aria-describedby={dubbel ? `${toonId}-dubbel` : undefined}
            onChange={(e) => onChange(setToon(plan, fase.id, e.target.value as Toon), { soort: 'bewerkt' })}
          >
            {TONEN.map((toon) => {
              const gebruikt = plan.fasen.some((f) => f.id !== fase.id && f.toon === toon)
              const naam = toonNaam(toon)
              return (
                <option key={toon} value={toon} disabled={gebruikt}>
                  {gebruikt ? t('editor.toonGebruikt', { toon: naam }) : naam}
                </option>
              )
            })}
          </select>
          {dubbel && <span id={`${toonId}-dubbel`} className="field-error">{t('editor.toonDubbel')}</span>}
        </div>
      </div>
      </div>
      <div className="fase-cellen" id={cellenId} hidden={!open}>
        {LIJSTEN.map((lijst) => (
          <LijstEditor key={lijst} fase={fase} lijst={lijst} plan={plan} readOnly={readOnly} onChange={onChange} sleep={sleep} plaatsItem={plaatsItem} />
        ))}
        <div className="editor-bellen">
          <h3>{t('editor.bellen')}</h3>
          {bellen.length === 0 ? (
            <p className="editor-leeg">{t('editor.bellenLeeg')}</p>
          ) : (
            <ul className="bellen-lijst">
              {/* React-tekst, nooit HTML (spec §10 punt 1). Bewerken kan bij "Wie bellen" hieronder. */}
              {bellen.map((c) => (
                <li key={c.id}>
                  <strong>{c.rol}</strong>
                  {c.naam ? ` ${c.naam}` : ''}
                  {c.telefoon ? `, ${c.telefoon}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

function LijstEditor({ fase, lijst, plan, readOnly, onChange, sleep, plaatsItem }: { fase: Fase; lijst: Lijst; plan: SignaleringsplanPayload; readOnly: boolean; onChange: (p: SignaleringsplanPayload, change: EditInfo) => void } & Plaats) {
  const titelId = `lijst-${fase.id}-${lijst}`
  const items = fase[lijst]
  const kanBij = kanItemToevoegen(fase, lijst)
  const [bewerk, setBewerk] = useState<string | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const sleepDoel = sleep.actief?.soort === 'item' && sleep.doel?.soort === 'item' && sleep.doel.faseId === fase.id && sleep.doel.lijst === lijst ? sleep.doel : null
  const knopRefs = useRef(new Map<string, HTMLButtonElement>())
  const toevoegRef = useRef<HTMLButtonElement>(null)
  const verplaatsRefs = useRef(new Map<string, HTMLButtonElement>())
  const [teVerwijderen, setTeVerwijderen] = useState<{ item: Item; n: number } | null>(null)
  const { notify } = useNotice()
  const kop = t(LIJST_TEKST[lijst])

  const voegToe = () => {
    const id = randomId()
    onChange(addItem(plan, fase.id, lijst, id), { soort: 'bewerkt' })
    setBewerk(id)
  }
  const sluit = (id: string) => {
    setBewerk(null)
    // De editor verdwijnt uit de DOM: de focus naar de knop van het item (WCAG 2.4.3).
    queueMicrotask(() => setTimeout(() => knopRefs.current.get(id)?.focus(), 0))
  }
  const verplaats = (item: Item, van: number, richting: -1 | 1) => {
    const naar = van + richting
    // Grensknoppen zijn aria-disabled en blijven focusbaar: een klik doet dan niets.
    if (naar < 0 || naar >= items.length) return
    onChange(moveItem(plan, fase.id, lijst, item.id, richting), { soort: 'bewerkt' })
    notify({ id: `verplaatst-${fase.id}-${lijst}`, tone: 'info', text: t('editor.itemVerplaatst', { lijst: kop, van: van + 1, naar: naar + 1, totaal: items.length }) })
    // De knop verhuist met het item: de focus er expliciet op houden (WCAG 2.4.3).
    queueMicrotask(() => setTimeout(() => verplaatsRefs.current.get(`${item.id}:${richting}`)?.focus(), 0))
  }
  const verplaatsRef = (key: string) => (el: HTMLButtonElement | null) => {
    if (el) verplaatsRefs.current.set(key, el)
    else verplaatsRefs.current.delete(key)
  }
  const doeVerwijder = (item: Item, n: number) => {
    onChange(removeItem(plan, fase.id, lijst, item.id), { soort: 'bewerkt' })
    notify({ tone: 'info', text: t('editor.itemVerwijderd', { n }) })
    // Het item verdwijnt: de focus naar de knop 'Toevoegen' van deze lijst, niet naar <body> (WCAG 2.4.3).
    // Pas na het sluiten van de dialoog: zolang ze modaal is, kan de rest van de pagina de focus niet krijgen.
    toevoegRef.current?.focus()
    setTimeout(() => toevoegRef.current?.focus(), 0)
  }
  const verwijder = (item: Item, n: number) => {
    if (item.html !== '') setTeVerwijderen({ item, n })
    else doeVerwijder(item, n)
  }

  return (
    <div className={sleepDoel ? 'editor-lijst cel-doel' : 'editor-lijst'} data-cel="" data-fase={fase.id} data-lijst={lijst}>
      <h3 id={titelId}>{kop}</h3>
      {items.length === 0 && !sleepDoel ? (
        <p className="editor-leeg">{t('editor.lijstLeeg')}</p>
      ) : (
        <ol className="editor-items" aria-labelledby={titelId}>
          {(() => {
            // De plek waar het gesleepte item landt, als zichtbare streep tussen de andere items.
            const plek = <li key="plek" className="drop-plek" aria-hidden="true" />
            const uit: React.ReactNode[] = []
            let k = 0
            const gesleept = sleep.actief?.soort === 'item' ? sleep.actief.id : null
            items.forEach((item, i) => {
              if (sleepDoel && item.id !== gesleept && sleepDoel.index === k) uit.push(plek)
              if (item.id !== gesleept) k++
              const n = i + 1
              const naam = t('editor.itemNaam', { lijst: kop, n })
              uit.push(
              <li key={item.id} className={gesleept === item.id ? 'editor-item sleept' : 'editor-item'} data-item-id={item.id}>
                {bewerk === item.id && !readOnly ? (
                  <ItemEditor
                    label={naam}
                    value={item.html}
                    onChange={(html) => onChange(setItemHtml(plan, fase.id, lijst, item.id, html), { soort: 'bewerkt', key: `item.${item.id}` })}
                    onDone={() => sluit(item.id)}
                    onRefused={(paste) => notify({ tone: 'warning', text: paste ? t('editor.plakTeLang') : t('editor.itemVol') })}
                  />
                ) : (
                  <>
                    {item.html === '' ? (
                      <p className="item-inhoud item-leeg">{t('editor.itemLeeg')}</p>
                    ) : (
                      // Gesaneerd tot p, br, strong, em, ul en li zonder attributen (spec §3.3.1).
                      // Een klik of tik op de tekst opent de editor in de cel; met het toetsenbord is er "Bewerken".
                      <div className="item-inhoud item-tikbaar" onClick={() => !readOnly && !heeftTekstselectie() && setBewerk(item.id)} dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.html, 'beperkt') }} />
                    )}
                    <div className="item-acties" role="group" aria-label={naam}>
                      <Button
                        id={`item-${item.id}`}
                        className="btn-klein sleep-handvat"
                        disabled={readOnly}
                        aria-expanded={menu === item.id}
                        aria-controls={`verplaats-${item.id}`}
                        aria-label={`${t('editor.verplaatsen')}: ${naam}`}
                        title={t('editor.verplaatsenTitel')}
                        {...sleep.handvat('item', item.id)}
                        onClick={() => {
                          if (!sleep.wasSleep()) setMenu((m) => (m === item.id ? null : item.id))
                        }}
                      >
                        ⠿
                      </Button>
                      <Button
                        ref={(el) => {
                          if (el) knopRefs.current.set(item.id, el)
                          else knopRefs.current.delete(item.id)
                        }}
                        className="btn-klein"
                        disabled={readOnly}
                        aria-label={`${t('editor.bewerken')}: ${naam}`}
                        onClick={() => setBewerk(item.id)}
                      >
                        {t('editor.bewerken')}
                      </Button>
                      <Button ref={verplaatsRef(`${item.id}:-1`)} className="btn-klein" disabled={readOnly} aria-disabled={i === 0} aria-label={`${t('editor.omhoog')}: ${naam}`} onClick={() => verplaats(item, i, -1)}>
                        {t('editor.omhoog')}
                      </Button>
                      <Button ref={verplaatsRef(`${item.id}:1`)} className="btn-klein" disabled={readOnly} aria-disabled={i === items.length - 1} aria-label={`${t('editor.omlaag')}: ${naam}`} onClick={() => verplaats(item, i, 1)}>
                        {t('editor.omlaag')}
                      </Button>
                      <Button variant="danger" className="btn-klein" disabled={readOnly} aria-label={`${t('editor.verwijderen')}: ${naam}`} onClick={() => verwijder(item, n)}>
                        {t('editor.verwijderen')}
                      </Button>
                    </div>
                    {menu === item.id && !readOnly && (
                      // Het toetsenbord- en tikalternatief voor slepen: elke cel als bestemming (WCAG 2.5.7).
                      <div className="verplaats-menu" id={`verplaats-${item.id}`} role="group" aria-label={`${t('editor.verplaatsGroep')}: ${naam}`}>
                        {plan.fasen.map((f, fi) =>
                          LIJSTEN.filter((l) => !(f.id === fase.id && l === lijst)).map((l) => {
                            const vol = !kanItemToevoegen(f, l)
                            const doelNaam = `${t('editor.faseTitel', { n: fi + 1, naam: f.naam })}, ${t(LIJST_TEKST[l])}`
                            return (
                              <Button
                                key={`${f.id}-${l}`}
                                className="btn-klein verplaats-doel"
                                aria-disabled={vol}
                                onClick={() => {
                                  if (vol) {
                                    notify({ id: 'sleep-vol', tone: 'warning', text: t('editor.sleepVol', { lijst: t(LIJST_TEKST[l]) }) })
                                    return
                                  }
                                  setMenu(null)
                                  plaatsItem(item.id, f.id, l, f[l].length)
                                }}
                              >
                                {vol ? t('editor.verplaatsDoelVol', { doel: doelNaam }) : t('editor.verplaatsDoel', { doel: doelNaam })}
                              </Button>
                            )
                          }),
                        )}
                      </div>
                    )}
                  </>
                )}
              </li>,
              )
            })
            if (sleepDoel && sleepDoel.index >= k) uit.push(plek)
            return uit
          })()}
        </ol>
      )}
      <Button ref={toevoegRef} disabled={readOnly || !kanBij} aria-describedby={kanBij ? undefined : `${titelId}-vol`} onClick={voegToe}>
        {t('editor.itemToevoegen', { lijst: kop })}
      </Button>
      <ConfirmDialog
        open={teVerwijderen !== null}
        texts={{ title: t('editor.itemVerwijderBevestiging'), confirm: t('editor.verwijderen'), cancel: t('editor.annuleren') }}
        onCancel={() => setTeVerwijderen(null)}
        onConfirm={() => {
          const v = teVerwijderen
          setTeVerwijderen(null)
          if (v) doeVerwijder(v.item, v.n)
        }}
      />
      {!kanBij && <p id={`${titelId}-vol`} className="editor-hint">{t('editor.lijstVol')}</p>}
    </div>
  )
}

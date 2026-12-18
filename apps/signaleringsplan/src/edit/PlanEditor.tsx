/*
 * De editor voor de plankop en de drie vaste fasen (#180, spec §2). Alles is met het toetsenbord te
 * bedienen en er is nergens slepen: een item verplaats je met "Omhoog" en "Omlaag" (WCAG 2.5.7).
 * Fasen zijn toe te voegen, te hernoemen, te herordenen (met knoppen) en te verwijderen, met minstens
 * één fase en hoogstens 6 (B-62, B-66, spec §2.2). Elke fase is herkenbaar aan naam, pictogram, rand en
 * patroon, niet alleen aan kleur (spec §7.1).
 *
 * In alleen-lezen (een plan van een nieuwere versie) zijn alle velden en knoppen uitgeschakeld en
 * zegt een tekst waarom. Items worden als gesaneerde HTML getoond (profiel `beperkt`, geen
 * attributen); alle andere inhoud is React-tekst (spec §10 punt 1).
 */
import { useId, useRef, useState } from 'react'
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
  moveItem,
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
      {plan.fasen.map((fase, index) => (
        <FaseEditor key={fase.id} fase={fase} nummer={index + 1} plan={plan} readOnly={readOnly} onChange={onChange} onVerwijderd={naVerwijderen} />
      ))}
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

function FaseEditor({ fase, nummer, plan, readOnly, onChange, onVerwijderd }: { fase: Fase; nummer: number; plan: SignaleringsplanPayload; readOnly: boolean; onChange: (p: SignaleringsplanPayload, change: EditInfo) => void; onVerwijderd: () => void }) {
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
    <section aria-labelledby={titelId} className={`editor-kaart fase-kaart fase-${fase.toon}`}>
      <div className="fase-band" aria-hidden="true" />
      <div className="fase-kop">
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
      {LIJSTEN.map((lijst) => (
        <LijstEditor key={lijst} fase={fase} lijst={lijst} plan={plan} readOnly={readOnly} onChange={onChange} />
      ))}
    </section>
  )
}

function LijstEditor({ fase, lijst, plan, readOnly, onChange }: { fase: Fase; lijst: Lijst; plan: SignaleringsplanPayload; readOnly: boolean; onChange: (p: SignaleringsplanPayload, change: EditInfo) => void }) {
  const titelId = `lijst-${fase.id}-${lijst}`
  const items = fase[lijst]
  const kanBij = kanItemToevoegen(fase, lijst)
  const [bewerk, setBewerk] = useState<string | null>(null)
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
    <div className="editor-lijst">
      <h3 id={titelId}>{kop}</h3>
      {items.length === 0 ? (
        <p className="editor-leeg">{t('editor.lijstLeeg')}</p>
      ) : (
        <ol className="editor-items" aria-labelledby={titelId}>
          {items.map((item, i) => {
            const n = i + 1
            const naam = t('editor.itemNaam', { lijst: kop, n })
            return (
              <li key={item.id} className="editor-item">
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
                      <div className="item-inhoud" dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.html, 'beperkt') }} />
                    )}
                    <div className="item-acties" role="group" aria-label={naam}>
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
                  </>
                )}
              </li>
            )
          })}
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

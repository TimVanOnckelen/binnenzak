/*
 * De editor voor de plankop en de fasen (#180, spec §2) als matrix (#222, B-70, design B): de fasen zijn rijen,
 * de vier lijsten en "Wie bellen" zijn kolommen, een item typ je in zijn cel. Op een smal scherm is elke fase
 * een kaart met de lijsten onder elkaar.
 *
 * Rustig: een item is een kaartje met een greep en een knop ⋯ die je pas ziet bij hover of focus (op touch
 * altijd). Het kaartmenu bevat Bewerken, Omhoog, Omlaag, Verplaatsen naar… en Verwijderen. Een klik of Enter op de
 * tekst bewerkt het item in het kaartje zelf. De fasekop is compact, met één knop ⋯ voor Hernoemen,
 * Omschrijving, Kleur, Omhoog, Omlaag en Verwijderen. De plankop is één regel; de vijf velden staan in een dialoog.
 *
 * Slepen met muis, pen en touch (sleep.ts) is er bovenop, nooit in de plaats van het toetsenbord
 * (WCAG 2.5.7): elk item heeft "Verplaatsen naar…", "Omhoog" en "Omlaag" in zijn menu; een fase heeft "Omhoog"
 * en "Omlaag". Het scherm toont waar een sleep landt.
 * Fasen zijn toe te voegen, te hernoemen, te herordenen en te verwijderen, met minstens één fase en hoogstens 6
 * (B-62, B-66, spec §2.2). Elke fase is herkenbaar aan naam, pictogram, rand en patroon, niet alleen aan kleur
 * (spec §7.1).
 *
 * In alleen-lezen (een plan van een nieuwere versie) zijn alle velden en knoppen uitgeschakeld en
 * zegt een tekst waarom. Items worden als gesaneerde HTML getoond (profiel `beperkt`, geen
 * attributen); alle andere inhoud is React-tekst (spec §10 punt 1).
 */
import { useId, useRef, useState, type Ref } from 'react'
import { heeftTekstselectie, useSleep, type Sleep, type SleepActief, type SleepDoel } from './sleep'
import { Button, ConfirmDialog, TextField, useNotice } from '@binnenzak/ui'
import { randomId } from '@binnenzak/core'
import { sanitizeHtml } from '@binnenzak/richtext'
import { LIJSTEN, SCHEMA_LIMITS, TONEN, type Contact, type Fase, type Item, type Lijst, type SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import type { EditInfo } from '../collab'
import { ContactDialoog } from './ContactenEditor'
import { CONTACT, useContactStapel } from './contactStapel'
import { Dialoog } from './Dialoog'
import { ItemEditor } from './ItemEditor'
import { Kaartmenu, type MenuActie } from './Kaartmenu'
import { ToonIcoon } from './toon'
import { toonNaam } from './toonTeksten'
import {
  addContact,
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
  naarRegel,
  removeContact,
  removeFase,
  removeItem,
  renameFase,
  setContactFase,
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

type Wijzig = (plan: SignaleringsplanPayload, change: EditInfo) => void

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
  /** De titel van het plan (h1), waar de app de focus op zet na openen. */
  titelRef?: Ref<HTMLHeadingElement>
}

const lokaleDatum = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "2026-12-16" als "16 dec. 2026" (of "16 december 2026"), zonder tijdzone-verschuiving. Leeg of ongeldig geeft ''. */
function datumTekst(iso: string | null | undefined, maand: 'short' | 'long'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '')
  if (!m) return ''
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: maand, year: 'numeric' }).format(d)
}

type Open = null | { soort: 'kop' } | { soort: 'contact'; id: string }

export function PlanEditor({ plan, readOnly, onChange, vandaag = lokaleDatum(new Date()), shared, bewaardTeller, titelRef }: Props) {
  const uitlegId = useId()
  const { notify } = useNotice()
  const toevoegRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<Open>(null)
  const stapel = useContactStapel({ plan, readOnly, onChange, shared, bewaardTeller })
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
    setTimeout(() => document.getElementById(`item-${itemId}`)?.focus(), 0)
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
  // "＋ contact" in een fase: een nieuwe contactpersoon die in die fase staat, meteen in de dialoog.
  const voegContactToe = (faseId: string) => {
    if (!stapel.kanBij || readOnly) return
    const id = randomId()
    onChange(setContactFase(addContact(plan, id), id, faseId, true), CONTACT)
    notify({ id: 'contact-toegevoegd', tone: 'info', text: t('contacten.toegevoegd', { n: plan.contacten.length + 1 }) })
    setOpen({ soort: 'contact', id })
  }
  const sluitContact = (c: Contact | undefined) => {
    setOpen(null)
    // Een contactpersoon waar niets in staat is een vergissing: stil weghalen.
    if (c && !c.rol && !c.naam && !c.telefoon && !c.wanneer) onChange(removeContact(plan, c.id), CONTACT)
  }
  const contactIndex = open?.soort === 'contact' ? plan.contacten.findIndex((c) => c.id === open.id) : -1
  const contact = contactIndex >= 0 ? plan.contacten[contactIndex] : undefined
  return (
    <div className="plan-editor">
      {readOnly && (
        <p className="editor-alleenlezen" id={uitlegId} role="note">{t('editor.alleenLezen')}</p>
      )}
      <PlanKop plan={plan} readOnly={readOnly} vandaag={vandaag} titelRef={titelRef} onBewerk={() => setOpen({ soort: 'kop' })} />
      {open?.soort === 'kop' && (
        <Dialoog titel={t('editor.kopTitel')} onSluit={() => setOpen(null)} klaarLabel={t('editor.klaarKort')} sluitLabel={t('editor.dialoogSluiten')}>
          <KopVelden plan={plan} readOnly={readOnly} vandaag={vandaag} onChange={onChange} />
        </Dialoog>
      )}
      {contact && (
        <ContactDialoog
          contact={contact}
          nummer={contactIndex + 1}
          totaal={plan.contacten.length}
          plan={plan}
          readOnly={readOnly}
          onChange={onChange}
          onSluit={() => sluitContact(contact)}
          onVerwijder={() => {
            stapel.verwijder(contact, contactIndex)
            setOpen(null)
            // De contactpersoon verdwijnt (en met haar de knop die de dialoog opende): de focus naar een plek erbij.
            setTimeout(() => document.querySelector<HTMLElement>('[data-contact-toevoegen]')?.focus(), 0)
          }}
        />
      )}
      <span id="bewerk-hint" className="sr-only">{t('editor.bewerkHint')}</span>
      <div className={sleep.actief ? 'matrix matrix-slepend' : 'matrix'}>
        <div className="matrix-kop" aria-hidden="true">
          <span />
          {LIJSTEN.map((l) => <span key={l}>{t(LIJST_TEKST[l])}</span>)}
          <span>{t('editor.bellen')}</span>
        </div>
        {plan.fasen.map((fase, index) => (
          <FaseRij key={fase.id} fase={fase} nummer={index + 1} plan={plan} readOnly={readOnly} onChange={onChange} onVerwijderd={naVerwijderen} sleep={sleep} plaatsItem={plaatsItem} openContact={(id) => setOpen({ soort: 'contact', id })} voegContactToe={voegContactToe} kanContactBij={stapel.kanBij} />
        ))}
      </div>
      <div className="fase-toevoegen">
        <Button
          ref={toevoegRef}
          className="stil-toevoegen"
          disabled={readOnly}
          aria-disabled={!kanBij}
          aria-describedby={kanBij ? undefined : 'fase-toevoegen-vol'}
          onClick={voegFaseToe}
        >
          <span aria-hidden="true">＋ </span>{t('editor.faseToevoegen')}
        </Button>
        {!kanBij && <p id="fase-toevoegen-vol" className="editor-hint">{t('editor.faseToevoegenVol')}</p>}
      </div>
    </div>
  )
}

function PlanKop({ plan, readOnly, vandaag, titelRef, onBewerk }: { plan: SignaleringsplanPayload; readOnly: boolean; vandaag: string; titelRef?: Ref<HTMLHeadingElement>; onBewerk: () => void }) {
  const { kop } = plan
  const datum = datumTekst(kop.opgesteldOp, 'short')
  const door = kop.opgesteldDoor ?? ''
  const regel = datum && door ? t('editor.kopOpgesteld', { datum, door }) : datum ? t('editor.kopOpgesteldDatum', { datum }) : door ? t('editor.kopOpgesteldDoor', { door }) : ''
  const evaluatie = datumTekst(kop.evaluatieOp, 'long')
  const voorbij = evaluatieVoorbij(kop.evaluatieOp, vandaag)
  return (
    <section className="plan-kop" aria-labelledby="plan-titel">
      <div className="plan-kop-tekst">
        <p className="plan-kop-label">{t('editor.kopLabel')}</p>
        {/* De voornaam als React-tekst, nooit als HTML (spec §10 punt 1); niet in document.title (§11.4). */}
        <h1 id="plan-titel" ref={titelRef} tabIndex={-1}>{kop.voornaam || t('app.naamloos')}</h1>
        <p className="plan-kop-regel">
          {regel}
          {regel && evaluatie ? ' · ' : ''}
          {evaluatie && <span className={voorbij ? 'chip chip-voorbij' : 'chip'}>{voorbij ? t('editor.evaluatieChipVoorbij', { datum: evaluatie }) : t('editor.evaluatieChip', { datum: evaluatie })}</span>}
          {!regel && !evaluatie && <span className="muted">{t('editor.kopLeeg')}</span>}
        </p>
      </div>
      <Button className="plan-kop-knop" disabled={readOnly} onClick={onBewerk}>
        <span aria-hidden="true">✎ </span>{t('editor.gegevensBewerken')}
      </Button>
    </section>
  )
}

function KopVelden({ plan, readOnly, vandaag, onChange }: { plan: SignaleringsplanPayload; readOnly: boolean; vandaag: string; onChange: Wijzig }) {
  const { kop } = plan
  return (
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
  )
}

interface Plaats {
  sleep: Sleep
  plaatsItem: (itemId: string, faseId: string, lijst: Lijst, index: number) => void
}

interface RijProps extends Plaats {
  fase: Fase
  nummer: number
  plan: SignaleringsplanPayload
  readOnly: boolean
  onChange: Wijzig
  onVerwijderd: () => void
  openContact: (id: string) => void
  voegContactToe: (faseId: string) => void
  kanContactBij: boolean
}

function FaseRij({ fase, nummer, plan, readOnly, onChange, onVerwijderd, sleep, plaatsItem, openContact, voegContactToe, kanContactBij }: RijProps) {
  const sleepDoel = sleep.actief?.soort === 'fase' && sleep.doel?.soort === 'fase' ? sleep.doel.positie : null
  const rijDoel = sleepDoel === null ? '' : sleepDoel === nummer - 1 ? ' fase-drop-boven' : sleepDoel === plan.fasen.length && nummer === plan.fasen.length ? ' fase-drop-onder' : ''
  const bellen = plan.contacten.filter((c) => c.faseIds.includes(fase.id))
  // Het concept van de naam: een ongeldige naam (leeg, te lang) komt nooit in het plan, maar de begeleider
  // ziet wat ze typt en waarom het niet kan (WCAG 3.3.1).
  const [concept, setConcept] = useState<string | null>(null)
  const [bewerkKop, setBewerkKop] = useState<null | 'naam' | 'omschrijving'>(null)
  const naam = concept ?? fase.naam
  const fout = concept === null ? null : faseNaamFout(concept)
  const titelId = `fase-${fase.id}`
  const totaal = plan.fasen.length
  const kanWeg = kanFaseVerwijderen(plan)
  const dubbel = plan.fasen.some((f) => f.id !== fase.id && f.toon === fase.toon)
  const [bevestig, setBevestig] = useState(false)
  const { notify } = useNotice()
  const titel = t('editor.faseTitel', { n: nummer, naam: fase.naam })
  const omschrijving = naarRegel(fase.omschrijving ?? '')
  const verplaats = (richting: -1 | 1) => {
    const naar = nummer - 1 + richting
    // Grensknoppen zijn aria-disabled en blijven focusbaar: een klik doet dan niets.
    if (naar < 0 || naar >= totaal) return
    onChange(moveFase(plan, fase.id, richting), { soort: 'bewerkt' })
    notify({ id: 'fase-verplaatst', tone: 'info', text: t('editor.faseVerplaatst', { van: nummer, naar: naar + 1, totaal }) })
  }
  const sluitKop = () => {
    setBewerkKop(null)
    setConcept(null)
    setTimeout(() => document.getElementById(titelId)?.focus(), 0)
  }
  const acties: MenuActie[] = [
    { id: 'hernoemen', label: t('editor.hernoemen'), onSelect: () => setBewerkKop('naam') },
    { id: 'omschrijving', label: t('editor.omschrijvingWijzigen'), onSelect: () => setBewerkKop('omschrijving') },
    {
      id: 'kleur',
      label: t('editor.kleur'),
      sub: TONEN.map((toon) => {
        const gebruikt = plan.fasen.some((f) => f.id !== fase.id && f.toon === toon)
        const tn = toonNaam(toon)
        return { id: `toon-${toon}`, label: gebruikt ? t('editor.toonGebruikt', { toon: tn }) : tn, uit: gebruikt, gekozen: toon === fase.toon, onSelect: () => onChange(setToon(plan, fase.id, toon), { soort: 'bewerkt' }) }
      }),
    },
    { id: 'omhoog', label: t('editor.omhoog'), uit: nummer === 1, blijfOpen: true, onSelect: () => verplaats(-1) },
    { id: 'omlaag', label: t('editor.omlaag'), uit: nummer === totaal, blijfOpen: true, onSelect: () => verplaats(1) },
    { id: 'verwijderen', label: t('editor.faseVerwijderen'), gevaar: true, uit: !kanWeg, uitleg: kanWeg ? undefined : t('editor.faseLaatste'), onSelect: () => kanWeg && setBevestig(true) },
  ]
  return (
    <section aria-labelledby={titelId} data-fase-rij={fase.id} className={`fase-rij fase-${fase.toon}${sleep.actief?.id === fase.id ? ' sleept' : ''}${rijDoel}`}>
      <div className="fase-kop">
        <div className="fase-band" aria-hidden="true" />
        <div className="fase-kop-inhoud">
          <div className="fase-kop-boven">
            {/* Alleen voor wie een aanwijzer heeft; met het toetsenbord zijn er Omhoog en Omlaag in het menu. */}
            <span className="grip sleep-handvat sleep-handvat-fase" aria-hidden="true" {...(readOnly ? {} : sleep.handvat('fase', fase.id))}>⋮⋮</span>
            <ToonIcoon toon={fase.toon} />
            {bewerkKop === 'naam' ? (
              <TextField
                label={t('editor.faseNaam')}
                labelHidden
                autoComplete="off"
                autoFocus
                        maxLength={SCHEMA_LIMITS.faseNaam}
                disabled={readOnly}
                value={naam}
                error={fout ? t(NAAM_FOUT[fout]) : undefined}
                wrapperClassName="fase-kop-veld"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const waarde = e.target.value
                  setConcept(waarde)
                  if (faseNaamFout(waarde) === null) onChange(renameFase(plan, fase.id, waarde), { soort: 'bewerkt', key: `fase.${fase.id}.naam` })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    sluitKop()
                  }
                }}
                onBlur={() => { setBewerkKop(null); setConcept(null) }}
              />
            ) : (
              <h2 id={titelId} tabIndex={-1}><span className="sr-only">{t('editor.faseNummer', { n: nummer })}</span>{fase.naam}</h2>
            )}
            <Kaartmenu knopId={`faseknop-${fase.id}`} knopLabel={t('editor.kaartmenuVoor', { naam: titel })} acties={acties} uit={readOnly} />
          </div>
          {bewerkKop === 'omschrijving' ? (
            <TextField
              label={t('editor.omschrijving')}
              labelHidden
              autoComplete="off"
              autoFocus
                    maxLength={SCHEMA_LIMITS.omschrijving}
              disabled={readOnly}
              value={omschrijving}
              wrapperClassName="fase-kop-veld"
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => onChange(setOmschrijving(plan, fase.id, e.target.value), { soort: 'bewerkt', key: `fase.${fase.id}.omschrijving` })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  sluitKop()
                }
              }}
              onBlur={() => setBewerkKop(null)}
            />
          ) : omschrijving !== '' ? (
            <p className="fase-omschrijving">{omschrijving}</p>
          ) : null}
          {dubbel && <p className="field-error">{t('editor.toonDubbel')}</p>}
        </div>
      </div>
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
      <div className="fase-cellen">
        {LIJSTEN.map((lijst) => (
          <LijstCel key={lijst} fase={fase} nummer={nummer} lijst={lijst} plan={plan} readOnly={readOnly} onChange={onChange} sleep={sleep} plaatsItem={plaatsItem} />
        ))}
        <div className="cel cel-bellen">
          <h3>{t('editor.bellen')}</h3>
          {/* React-tekst, nooit HTML (spec §10 punt 1). Een klik bewerkt de contactpersoon in een dialoog. */}
          {bellen.map((c) => (
            <button key={c.id} type="button" className="contact-kaart" disabled={readOnly} aria-describedby="bewerk-hint" onClick={() => openContact(c.id)}>
              <strong>{c.rol || <span className="muted">{t('editor.rolLeeg')}</span>}</strong>
              {c.wanneer ? <span className="contact-wanneer">{c.wanneer}</span> : null}
              {c.naam || c.telefoon ? <span className="contact-gegevens">{[c.naam, c.telefoon].filter(Boolean).join(', ')}</span> : null}
            </button>
          ))}
          <button
            type="button"
            className="add"
            data-contact-toevoegen=""
            disabled={readOnly}
            aria-disabled={!kanContactBij}
            aria-label={t('editor.contactToevoegenAan', { fase: titel })}
            onClick={() => voegContactToe(fase.id)}
          >
            <span aria-hidden="true">＋ </span>{t('editor.contactToevoegen')}
          </button>
          {!kanContactBij && <p className="editor-hint">{t('contacten.vol')}</p>}
        </div>
      </div>
    </section>
  )
}

function LijstCel({ fase, nummer, lijst, plan, readOnly, onChange, sleep, plaatsItem }: { fase: Fase; nummer: number; lijst: Lijst; plan: SignaleringsplanPayload; readOnly: boolean; onChange: Wijzig } & Plaats) {
  const titelId = `lijst-${fase.id}-${lijst}`
  const items = fase[lijst]
  const kanBij = kanItemToevoegen(fase, lijst)
  const [bewerk, setBewerk] = useState<string | null>(null)
  const sleepDoel = sleep.actief?.soort === 'item' && sleep.doel?.soort === 'item' && sleep.doel.faseId === fase.id && sleep.doel.lijst === lijst ? sleep.doel : null
  const toevoegRef = useRef<HTMLButtonElement>(null)
  const [teVerwijderen, setTeVerwijderen] = useState<{ item: Item; n: number } | null>(null)
  const { notify } = useNotice()
  const kop = t(LIJST_TEKST[lijst])
  const faseNaam = t('editor.faseTitel', { n: nummer, naam: fase.naam })

  const voegToe = () => {
    if (!kanBij || readOnly) return
    const id = randomId()
    onChange(addItem(plan, fase.id, lijst, id), { soort: 'bewerkt' })
    setBewerk(id)
  }
  const sluit = (id: string, opBlur: boolean) => {
    setBewerk(null)
    const item = items.find((i) => i.id === id)
    // Een nieuw kaartje waar niets in kwam, verdwijnt stil.
    if (item && item.html === '') {
      onChange(removeItem(plan, fase.id, lijst, id), { soort: 'bewerkt' })
      if (!opBlur) setTimeout(() => toevoegRef.current?.focus(), 0)
      return
    }
    // De editor verdwijnt uit de DOM: de focus naar de tekst van het item (WCAG 2.4.3), tenzij de focus al elders is.
    if (!opBlur) queueMicrotask(() => setTimeout(() => document.getElementById(`itemtekst-${id}`)?.focus(), 0))
  }
  const verplaats = (item: Item, van: number, richting: -1 | 1) => {
    const naar = van + richting
    // Grensknoppen zijn aria-disabled en blijven focusbaar: een klik doet dan niets.
    if (naar < 0 || naar >= items.length) return
    onChange(moveItem(plan, fase.id, lijst, item.id, richting), { soort: 'bewerkt' })
    notify({ id: `verplaatst-${fase.id}-${lijst}`, tone: 'info', text: t('editor.itemVerplaatst', { lijst: kop, van: van + 1, naar: naar + 1, totaal: items.length }) })
  }
  const doeVerwijder = (item: Item, n: number) => {
    onChange(removeItem(plan, fase.id, lijst, item.id), { soort: 'bewerkt' })
    notify({ tone: 'info', text: t('editor.itemVerwijderd', { n }) })
    // Het item verdwijnt: de focus naar de regel 'toevoegen' van deze lijst, niet naar <body> (WCAG 2.4.3).
    // Pas na het sluiten van de dialoog: zolang ze modaal is, kan de rest van de pagina de focus niet krijgen.
    toevoegRef.current?.focus()
    setTimeout(() => toevoegRef.current?.focus(), 0)
  }
  const verwijder = (item: Item, n: number) => {
    if (item.html !== '') setTeVerwijderen({ item, n })
    else doeVerwijder(item, n)
  }
  const bestemmingen = (item: Item): MenuActie[] =>
    plan.fasen.flatMap((f, fi) =>
      LIJSTEN.filter((l) => !(f.id === fase.id && l === lijst)).map((l) => {
        const vol = !kanItemToevoegen(f, l)
        const doelNaam = `${t('editor.faseTitel', { n: fi + 1, naam: f.naam })}, ${t(LIJST_TEKST[l])}`
        return {
          id: `naar-${f.id}-${l}`,
          label: vol ? t('editor.verplaatsDoelVol', { doel: doelNaam }) : t('editor.verplaatsDoel', { doel: doelNaam }),
          uit: vol,
          onUit: () => notify({ id: 'sleep-vol', tone: 'warning', text: t('editor.sleepVol', { lijst: t(LIJST_TEKST[l]) }) }),
          onSelect: () => plaatsItem(item.id, f.id, l, f[l].length),
        }
      }),
    )

  return (
    <div className={sleepDoel ? 'cel cel-doel' : 'cel'} data-cel="" data-fase={fase.id} data-lijst={lijst}>
      <h3 id={titelId}>{kop}</h3>
      {items.length === 0 && !sleepDoel ? null : (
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
              const acties: MenuActie[] = [
                { id: 'bewerken', label: t('editor.bewerken'), onSelect: () => setBewerk(item.id) },
                { id: 'omhoog', label: t('editor.omhoog'), uit: i === 0, blijfOpen: true, onSelect: () => verplaats(item, i, -1) },
                { id: 'omlaag', label: t('editor.omlaag'), uit: i === items.length - 1, blijfOpen: true, onSelect: () => verplaats(item, i, 1) },
                { id: 'verplaatsen', label: t('editor.verplaatsenNaar'), sub: bestemmingen(item) },
                { id: 'verwijderen', label: t('editor.verwijderen'), gevaar: true, onSelect: () => verwijder(item, n) },
              ]
              uit.push(
                <li key={item.id} className={gesleept === item.id ? 'it sleept' : bewerk === item.id ? 'it it-bewerkt' : 'it'} data-item-id={item.id}>
                  {bewerk === item.id && !readOnly ? (
                    <ItemEditor
                      label={naam}
                      value={item.html}
                      onChange={(html) => onChange(setItemHtml(plan, fase.id, lijst, item.id, html), { soort: 'bewerkt', key: `item.${item.id}` })}
                      onDone={(opBlur) => sluit(item.id, opBlur === true)}
                      onRefused={(paste) => notify({ tone: 'warning', text: paste ? t('editor.plakTeLang') : t('editor.itemVol') })}
                    />
                  ) : (
                    <>
                      <span className="grip sleep-handvat" aria-hidden="true" {...(readOnly ? {} : sleep.handvat('item', item.id))}>⋮⋮</span>
                      {/* Gesaneerd tot p, br, strong, em, ul en li zonder attributen (spec §3.3.1). Een klik of Enter op de tekst
                          bewerkt het item in het kaartje zelf; het kaartmenu heeft ook "Bewerken". */}
                      {item.html === '' ? (
                        <div id={`itemtekst-${item.id}`} className="item-inhoud item-tikbaar item-leeg" role="button" tabIndex={0} aria-describedby="bewerk-hint" onClick={() => !readOnly && setBewerk(item.id)} onKeyDown={(e) => { if (!readOnly && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setBewerk(item.id) } }}>{t('editor.itemLeeg')}</div>
                      ) : (
                        <div
                          id={`itemtekst-${item.id}`}
                          className="item-inhoud item-tikbaar"
                          role="button"
                          tabIndex={0}
                          aria-describedby="bewerk-hint"
                          onClick={() => !readOnly && !heeftTekstselectie() && !sleep.wasSleep() && setBewerk(item.id)}
                          onKeyDown={(e) => { if (!readOnly && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setBewerk(item.id) } }}
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.html, 'beperkt') }}
                        />
                      )}
                      <Kaartmenu knopId={`item-${item.id}`} knopLabel={t('editor.kaartmenuVoor', { naam })} acties={acties} uit={readOnly} />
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
      <button ref={toevoegRef} type="button" className="add" disabled={readOnly} aria-disabled={!kanBij} aria-label={t('editor.toevoegenAan', { lijst: kop, fase: faseNaam })} aria-describedby={kanBij ? undefined : `${titelId}-vol`} onClick={voegToe}>
        <span aria-hidden="true">＋ </span>{t('editor.toevoegen')}
      </button>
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

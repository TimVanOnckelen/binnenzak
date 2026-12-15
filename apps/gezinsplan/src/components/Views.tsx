import { Button, Checkbox, TextField, noticeTextId } from '@binnenzak/ui'
import { t } from '../i18n'
import { FiCheck } from 'react-icons/fi'
import type { FamilyPlan } from '../types'
import { COLORS } from '../constants'
import { type Step, STANDARD_DOMAINS, findAspect, isEmptyHtml, newAspect, nextColor, questionsFor, stripHtml } from '../model'
import { usePlan } from './PlanContext'
import { pickedImageToDataUrl } from '../imageUpload'
import { isSafeImageDataUrl } from '../sanitize'
import { fitsInPlan, jsonBytes } from '../planSize'
import { textImageTooLarge } from './texts'
import { useNotice } from './useNotice'
import { DomainEditor, ColorSwatches } from './DomainEditor'
import { useAddPoint } from './useAddPoint'
import { ReadingList } from './ReadingView'
import { useState } from 'react'
import { useIsPhone } from '../useIsPhone'

/* ---------- Person (name + photo) ---------- */

const FOTO_MELDING_ID = 'foto-geweigerd'

export function PersonFields() {
  const { plan, update, planBytes } = usePlan()
  const { notify } = useNotice()
  // De foutmelding hoort bij de fotoknop (WCAG 3.3.1); de live region kondigt ze aan (4.1.3).
  const [fotoFout, setFotoFout] = useState(false)
  const pickPhoto = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      // Same format/size rules as normalizePlan, so the photo is not dropped on reload.
      void pickedImageToDataUrl(file).then((r) => {
        if (!r.ok) {
          setFotoFout(true)
          return notify({ tone: 'error', id: FOTO_MELDING_ID, text: r.message, focus: true })
        }
        // Hard limit of 10 MB per plan (ADR-0003 punt 6); the old photo is replaced, so it no longer counts.
        const old = isSafeImageDataUrl(plan.familyMember.photo) ? jsonBytes(plan.familyMember.photo) : 0
        if (!fitsInPlan(planBytes() - old, jsonBytes(r.src))) {
          setFotoFout(true)
          return notify({ tone: 'error', id: FOTO_MELDING_ID, text: textImageTooLarge(), focus: true })
        }
        setFotoFout(false)
        update((d) => { d.familyMember.photo = r.src })
      })
    }
    input.click()
  }
  // Checked again at render time, not only in normalizePlan: an external URL here would be
  // fetched on every render and leak IP and time to a third party (#4, ADR-0001).
  const photo = isSafeImageDataUrl(plan.familyMember.photo) ? plan.familyMember.photo : undefined
  return (
    <div className="person">
      <Button variant="bare" className="photo" onClick={pickPhoto} aria-describedby={fotoFout ? noticeTextId(FOTO_MELDING_ID) : undefined} aria-label={photo ? t('views.fotoWijzigen') : t('views.fotoToevoegen')}>
        {photo ? <img src={photo} alt="" /> : <span>{t('views.foto')}</span>}
      </Button>
      <div className="person-name">
        <TextField
          id="member-name"
          label={t('views.planVoor')}
          bare
          autoComplete="off"
          value={plan.familyMember.name}
          placeholder={t('views.naamVanDeJongere')}
          onChange={(e) => {
            const name = e.target.value
            update((d) => { d.familyMember.name = name }, 'member-name')
          }}
        />
      </div>
      {photo && (
        <Button variant="link-muted" onClick={() => update((d) => { d.familyMember.photo = undefined })}>
          {t('views.fotoWeg')}</Button>
      )}
    </div>
  )
}

/* ---------- Choosing domains (empty state + first step) ---------- */

export function DomainPicker({ compact = false }: { compact?: boolean }) {
  const { plan, update } = usePlan()
  const has = (t: string) => plan.aspects.some((a) => a.title.toLowerCase() === t.toLowerCase())
  const toggle = (title: string) =>
    update((d) => {
      const i = d.aspects.findIndex((a) => a.title.toLowerCase() === title.toLowerCase())
      if (i >= 0) {
        // Only remove an untouched domain; never throw away written text silently.
        const a = d.aspects[i]
        if (a.details.every((x) => isEmptyHtml(x.content)) && !a.subAspects?.length) d.aspects.splice(i, 1)
      } else d.aspects.push(newAspect(title, nextColor(d)))
    })
  return (
    <fieldset className={`picker ${compact ? 'compact' : ''}`}>
      <legend>{t('views.welkeLevensdomeinenBesprekenJullie')}</legend>
      <div className="picker-grid">
        {STANDARD_DOMAINS.map((domein) => (
          <Checkbox key={domein} label={domein} checked={has(domein)} onChange={() => toggle(domein)} />
        ))}
      </div>
      <AddDomainButton />
    </fieldset>
  )
}

export function AddDomainButton({ label = '+ Eigen domein' }: { label?: string }) {
  const { update } = usePlan()
  return (
    <Button variant="link"
      onClick={() => {
        let id = ''
        update((d) => {
          const a = newAspect('', nextColor(d))
          id = a.id
          d.aspects.push(a)
        })
        requestAnimationFrame(() => {
          document.getElementById(`title-${id}`)?.focus()
          document.getElementById(`domain-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        })
      }}
    >
      {label}
    </Button>
  )
}

/* ---------- Overview: the whole plan as one document ---------- */

export function OverviewView({ onLoadExample }: { onLoadExample: () => void }) {
  const { plan } = usePlan()
  // Smartphone (B-06, #16): standaard lezen, bewerken per domein. `editAll` zet de volledige editor aan.
  const phone = useIsPhone()
  const [editAll, setEditAll] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  // Keep the domain checklist visible until something has been written,
  // so several domains can be picked in one go.
  const untouched = plan.aspects.every((a) => a.details.every((d) => isEmptyHtml(d.content)) && !a.subAspects?.length)
  return (
    <div className="doc">
      <PersonFields />
      {untouched && (
        <div className="empty">
          {plan.aspects.length === 0 && (
            <p>{t('views.kiesDeLevensdomeinenOmMee')}</p>
          )}
          <DomainPicker />
          {plan.aspects.length === 0 && (
            <p className="muted">
              {t('views.eerstEensRondkijken')}{' '}
              <Button variant="link" inline onClick={onLoadExample}>
                {t('views.laadEenVoorbeeldplan')}</Button>
            </p>
          )}
        </div>
      )}
      {phone && !editAll && plan.aspects.length > 0 ? (
        <ReadingList editing={editing} onEdit={setEditing} onDone={() => setEditing(null)} />
      ) : (
        plan.aspects.map((a, i) => <DomainEditor key={a.id} aspect={a} index={i} count={plan.aspects.length} />)
      )}
      {phone && plan.aspects.length > 0 && (
        <Button className="read-toggle" onClick={() => { setEditAll((v) => !v); setEditing(null) }}>
          {editAll ? t('reading.lezen') : t('reading.alles')}
        </Button>
      )}
      {!untouched && (
        <div className="doc-foot">
          <AddDomainButton label={t('views.domeinToevoegen')} />
        </div>
      )}
    </div>
  )
}

/* ---------- Step by step ---------- */


const filled = (plan: FamilyPlan, id: string) => {
  const a = findAspect(plan, id)?.aspect
  return !!a && a.details.some((d) => !isEmptyHtml(d.content))
}

export function Stepper({ steps, current, onGo }: { steps: Step[]; current: number; onGo: (i: number) => void }) {
  const { plan } = usePlan()
  return (
    <nav className="stepper" aria-label={t('views.stappen')}>
      <ol>
        {steps.map((s, i) => {
          const title =
            s.kind === 'person' ? t('views.jongere') : s.kind === 'review' ? t('views.nakijken') : findAspect(plan, s.id)?.aspect.title || t('views.naamloos')
          const done = s.kind === 'domain' && filled(plan, s.id)
          return (
            <li key={s.kind === 'domain' ? s.id : s.kind}>
              <Button variant="bare" aria-current={i === current ? 'step' : undefined} onClick={() => onGo(i)}>
                <span className="step-num">{done ? <FiCheck aria-label={t('views.ingevuld')} /> : i + 1}</span>
                {title}
              </Button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function StepView({
  steps,
  current,
  onGo,
  onPrint,
  onExportPng,
  onSaveFile,
}: {
  steps: Step[]
  current: number
  onGo: (i: number) => void
  onPrint: () => void
  onExportPng: () => void
  onSaveFile: () => void
}) {
  const { plan } = usePlan()
  const step = steps[Math.min(current, steps.length - 1)]
  const prev = current > 0 ? current - 1 : null
  const next = current < steps.length - 1 ? current + 1 : null
  const label = (i: number) => {
    const s = steps[i]
    return s.kind === 'person' ? t('views.jongere') : s.kind === 'review' ? t('views.nakijken') : findAspect(plan, s.id)?.aspect.title || t('views.naamloos')
  }

  return (
    <div className="doc">
      {step.kind === 'person' && (
        <>
          <h1 className="step-title">{t('views.overDeJongere')}</h1>
          <PersonFields />
          <DomainPicker compact />
        </>
      )}
      {step.kind === 'domain' && <DomainStep id={step.id} />}
      {step.kind === 'review' && <ReviewStep onGo={onGo} steps={steps} onPrint={onPrint} onExportPng={onExportPng} onSaveFile={onSaveFile} />}

      <div className="step-nav">
        {prev !== null ? (
          <Button onClick={() => onGo(prev)}>
            ← {label(prev)}
          </Button>
        ) : (
          <span />
        )}
        {next !== null && (
          <Button variant="primary" onClick={() => onGo(next)}>
            {label(next)} →
          </Button>
        )}
      </div>
    </div>
  )
}

function DomainStep({ id }: { id: string }) {
  const { plan, update } = usePlan()
  const addPoint = useAddPoint()
  const found = findAspect(plan, id)
  if (!found) return null
  const aspect = found.aspect
  const index = plan.aspects.indexOf(aspect)
  const used = new Set(aspect.details.map((d) => stripHtml(d.content).split(':')[0].trim().toLowerCase()))
  const questions = questionsFor(aspect.title).filter((q) => !used.has(q.toLowerCase()))

  return (
    <div className="domain-step">
      <div className="step-head">
        <ColorSwatches aspect={aspect} palette={COLORS} />
        <TextField
          id={`title-${aspect.id}`}
          label={t('views.naamVanDomein')}
          labelHidden
          bare
          wrapperClassName="step-title-field"
          className="step-title-input"
          autoComplete="off"
          value={aspect.title}
          placeholder={t('views.naamVanDomein')}
          onChange={(e) => {
            const title = e.target.value
            update((d) => { const f = findAspect(d, id); if (f) f.aspect.title = title }, `title-${id}`)
          }}
        />
      </div>
      <div className="step-cols">
        <div className="step-main">
          <DomainEditor aspect={aspect} index={index} count={plan.aspects.length} showTitle={false} />
        </div>
        {questions.length > 0 && (
          <aside className="prompts" aria-label={t('views.hulpvragen')}>
            <h2>{t('views.hulpvragen')}</h2>
            <p className="muted">{t('views.klikOmAlsPuntToe')}</p>
            <ul>
              {questions.map((q) => (
                <li key={q}>
                  <Button variant="bare" className="prompt" onClick={() => addPoint(aspect.id, `<p><strong>${q}:</strong>\u00a0</p>`)}>
                    {q}?
                  </Button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  )
}

function ReviewStep({
  steps,
  onGo,
  onPrint,
  onExportPng,
  onSaveFile,
}: {
  steps: Step[]
  onGo: (i: number) => void
  onPrint: () => void
  onExportPng: () => void
  onSaveFile: () => void
}) {
  const { plan } = usePlan()
  const issues: { text: string; step: number }[] = []
  if (!plan.familyMember.name.trim()) issues.push({ text: t('views.deNaamVanDeJongere'), step: 0 })
  steps.forEach((s, i) => {
    if (s.kind !== 'domain') return
    const a = findAspect(plan, s.id)?.aspect
    if (!a) return
    if (!a.title.trim()) issues.push({ text: t('views.eenDomeinHeeftNogGeen'), step: i })
    const empty = a.details.filter((d) => isEmptyHtml(d.content)).length
    if (a.details.length === empty) issues.push({ text: t('views.heeftNogGeenInhoud', { titel: a.title || t('views.naamloos') }), step: i })
    else if (empty) issues.push({ text: t('views.heeftLegePunten', { titel: a.title, n: empty }), step: i })
  })

  return (
    <>
      <h1 className="step-title">{t('views.nakijken')}</h1>
      {issues.length === 0 ? (
        <p>{t('views.allesIsIngevuldBekijkHet')}</p>
      ) : (
        <ul className="issues">
          {issues.map((it, i) => (
            <li key={i}>
              {it.text}{' '}
              <Button variant="link" inline onClick={() => onGo(it.step)}>
                {t('views.gaNaarStap')}</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="review-actions">
        <Button variant="primary" onClick={onPrint}>{t('views.afdrukkenOfPdf')}</Button>
        <Button onClick={onExportPng}>{t('views.afbeeldingPng')}</Button>
        <Button onClick={onSaveFile}>{t('views.bewarenAlsBestand')}</Button>
      </div>
      <p className="muted small">
        {t('views.hetPlanStaatAlleenOp')}</p>
    </>
  )
}

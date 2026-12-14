import { FiCheck } from 'react-icons/fi'
import type { FamilyPlan } from '../types'
import { COLORS } from '../constants'
import { type Step, STANDARD_DOMAINS, findAspect, isEmptyHtml, newAspect, nextColor, questionsFor, stripHtml } from '../model'
import { usePlan } from './PlanContext'
import { pickedImageToDataUrl } from '../imageUpload'
import { isSafeImageDataUrl } from '../sanitize'
import { fitsInPlan, jsonBytes } from '../planSize'
import { TEXT_IMAGE_TOO_LARGE } from './texts'
import { useNotice } from './useNotice'
import { DomainEditor, ColorSwatches } from './DomainEditor'
import { useAddPoint } from './useAddPoint'

/* ---------- Person (name + photo) ---------- */

export function PersonFields() {
  const { plan, update, planBytes } = usePlan()
  const { notify } = useNotice()
  const pickPhoto = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      // Same format/size rules as normalizePlan, so the photo is not dropped on reload.
      void pickedImageToDataUrl(file).then((r) => {
        if (!r.ok) return notify({ tone: 'error', text: r.message, focus: true })
        // Hard limit of 10 MB per plan (ADR-0003 punt 6); the old photo is replaced, so it no longer counts.
        const old = isSafeImageDataUrl(plan.familyMember.photo) ? jsonBytes(plan.familyMember.photo) : 0
        if (!fitsInPlan(planBytes() - old, jsonBytes(r.src))) return notify({ tone: 'error', text: TEXT_IMAGE_TOO_LARGE, focus: true })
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
      <button type="button" className="photo" onClick={pickPhoto} aria-label={photo ? 'Foto wijzigen' : 'Foto toevoegen'}>
        {photo ? <img src={photo} alt="" /> : <span>Foto</span>}
      </button>
      <div className="person-name">
        <label htmlFor="member-name">Plan voor</label>
        <input
          id="member-name"
          autoComplete="off"
          value={plan.familyMember.name}
          placeholder="Naam van de jongere"
          onChange={(e) => {
            const name = e.target.value
            update((d) => { d.familyMember.name = name }, 'member-name')
          }}
        />
      </div>
      {photo && (
        <button type="button" className="link-btn muted" onClick={() => update((d) => { d.familyMember.photo = undefined })}>
          Foto weg
        </button>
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
      <legend>Welke levensdomeinen bespreken jullie?</legend>
      <div className="picker-grid">
        {STANDARD_DOMAINS.map((t) => (
          <label key={t} className="check">
            <input type="checkbox" checked={has(t)} onChange={() => toggle(t)} />
            {t}
          </label>
        ))}
      </div>
      <AddDomainButton />
    </fieldset>
  )
}

export function AddDomainButton({ label = '+ Eigen domein' }: { label?: string }) {
  const { update } = usePlan()
  return (
    <button
      type="button"
      className="link-btn"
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
    </button>
  )
}

/* ---------- Overview: the whole plan as one document ---------- */

export function OverviewView({ onLoadExample }: { onLoadExample: () => void }) {
  const { plan } = usePlan()
  // Keep the domain checklist visible until something has been written,
  // so several domains can be picked in one go.
  const untouched = plan.aspects.every((a) => a.details.every((d) => isEmptyHtml(d.content)) && !a.subAspects?.length)
  return (
    <div className="doc">
      <PersonFields />
      {untouched && (
        <div className="empty">
          {plan.aspects.length === 0 && (
            <p>Kies de levensdomeinen om mee te starten. Je kunt later altijd domeinen toevoegen, hernoemen of herschikken.</p>
          )}
          <DomainPicker />
          {plan.aspects.length === 0 && (
            <p className="muted">
              Eerst eens rondkijken?{' '}
              <button type="button" className="link-btn inline" onClick={onLoadExample}>
                Laad een voorbeeldplan
              </button>
            </p>
          )}
        </div>
      )}
      {plan.aspects.map((a, i) => (
        <DomainEditor key={a.id} aspect={a} index={i} count={plan.aspects.length} />
      ))}
      {!untouched && (
        <div className="doc-foot">
          <AddDomainButton label="+ Domein toevoegen" />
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
    <nav className="stepper" aria-label="Stappen">
      <ol>
        {steps.map((s, i) => {
          const title =
            s.kind === 'person' ? 'Jongere' : s.kind === 'review' ? 'Nakijken' : findAspect(plan, s.id)?.aspect.title || 'Naamloos'
          const done = s.kind === 'domain' && filled(plan, s.id)
          return (
            <li key={s.kind === 'domain' ? s.id : s.kind}>
              <button type="button" aria-current={i === current ? 'step' : undefined} onClick={() => onGo(i)}>
                <span className="step-num">{done ? <FiCheck aria-label="ingevuld" /> : i + 1}</span>
                {title}
              </button>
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
    return s.kind === 'person' ? 'Jongere' : s.kind === 'review' ? 'Nakijken' : findAspect(plan, s.id)?.aspect.title || 'Naamloos'
  }

  return (
    <div className="doc">
      {step.kind === 'person' && (
        <>
          <h1 className="step-title">Over de jongere</h1>
          <PersonFields />
          <DomainPicker compact />
        </>
      )}
      {step.kind === 'domain' && <DomainStep id={step.id} />}
      {step.kind === 'review' && <ReviewStep onGo={onGo} steps={steps} onPrint={onPrint} onExportPng={onExportPng} onSaveFile={onSaveFile} />}

      <div className="step-nav">
        {prev !== null ? (
          <button type="button" className="btn" onClick={() => onGo(prev)}>
            ← {label(prev)}
          </button>
        ) : (
          <span />
        )}
        {next !== null && (
          <button type="button" className="btn btn-ink" onClick={() => onGo(next)}>
            {label(next)} →
          </button>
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
        <input
          id={`title-${aspect.id}`}
          className="step-title-input"
          autoComplete="off"
          value={aspect.title}
          placeholder="Naam van domein"
          aria-label="Naam van domein"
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
          <aside className="prompts" aria-label="Hulpvragen">
            <h2>Hulpvragen</h2>
            <p className="muted">Klik om als punt toe te voegen.</p>
            <ul>
              {questions.map((q) => (
                <li key={q}>
                  <button type="button" className="prompt" onClick={() => addPoint(aspect.id, `<p><strong>${q}:</strong>\u00a0</p>`)}>
                    {q}?
                  </button>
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
  if (!plan.familyMember.name.trim()) issues.push({ text: 'De naam van de jongere ontbreekt.', step: 0 })
  steps.forEach((s, i) => {
    if (s.kind !== 'domain') return
    const a = findAspect(plan, s.id)?.aspect
    if (!a) return
    if (!a.title.trim()) issues.push({ text: 'Een domein heeft nog geen naam.', step: i })
    const empty = a.details.filter((d) => isEmptyHtml(d.content)).length
    if (a.details.length === empty) issues.push({ text: `“${a.title || 'Naamloos'}” heeft nog geen inhoud.`, step: i })
    else if (empty) issues.push({ text: `“${a.title}” heeft ${empty} leeg punt${empty > 1 ? 'en' : ''}.`, step: i })
  })

  return (
    <>
      <h1 className="step-title">Nakijken</h1>
      {issues.length === 0 ? (
        <p>Alles is ingevuld. Bekijk het plan rechts nog eens samen.</p>
      ) : (
        <ul className="issues">
          {issues.map((it, i) => (
            <li key={i}>
              {it.text}{' '}
              <button type="button" className="link-btn inline" onClick={() => onGo(it.step)}>
                Ga naar stap
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="review-actions">
        <button type="button" className="btn btn-ink" onClick={onPrint}>Afdrukken of PDF</button>
        <button type="button" className="btn" onClick={onExportPng}>Afbeelding (PNG)</button>
        <button type="button" className="btn" onClick={onSaveFile}>Bewaren als bestand</button>
      </div>
      <p className="muted small">
        Het plan staat alleen op dit toestel. Bewaar het als bestand als je er later op een andere computer aan wilt verder werken.
      </p>
    </>
  )
}

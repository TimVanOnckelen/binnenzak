import { Button } from '@binnenzak/ui'
import { useEffect, useRef } from 'react'
import { t } from '../i18n'
import type { LifeAspect } from '../types'
import { isEmptyHtml } from '../model'
import { usePlan } from './PlanContext'
import { DomainEditor } from './DomainEditor'
import { SafeHtml } from './PlanPreview'

/*
 * Leesweergave voor smartphones (B-06, #16): op een smal scherm ligt de nadruk op lezen en kleine
 * aanvullingen. Elk domein staat als tekst; "Bewerken" opent alleen dat domein in de editor, zodat
 * het schermtoetsenbord niet bij elke tik opspringt en er minder gescrold wordt.
 * De inhoud wordt net als in de mindmap bij het renderen gesaneerd (#51).
 */

function ReadSection({ aspect, sub, onEdit }: { aspect: LifeAspect; sub?: boolean; onEdit?: () => void }) {
  const id = aspect.id
  const title = aspect.title || t('reading.naamloos')
  // Een domein met alleen onderdelen is niet leeg: de inhoud staat dan in de onderdelen.
  const empty = aspect.details.every((d) => isEmptyHtml(d.content)) && !aspect.subAspects?.length
  return (
    <section className={sub ? 'read-section read-sub' : 'read-section'} aria-label={title}>
      <header className="read-head">
        <span className="swatch" style={{ background: aspect.color }} aria-hidden />
        <h2 className="read-title">{title}</h2>
        {onEdit && (
          <Button data-edit-id={id} aria-label={t('reading.bewerkenVan', { titel: title })} onClick={onEdit}>
            {t('reading.bewerken')}
          </Button>
        )}
      </header>
      {empty ? (
        <p className="muted small">{t('reading.leeg')}</p>
      ) : (
        aspect.details.map((d) => (
          <div className="read-point" key={d.id}>
            <SafeHtml html={d.content} />
            {d.sections?.map((s) => (
              <div className="read-col" key={s.id}>
                <strong>{s.title}</strong>
                <SafeHtml html={s.content} />
              </div>
            ))}
          </div>
        ))
      )}
      {!sub && aspect.subAspects?.map((s) => <ReadSection key={s.id} aspect={s} sub />)}
    </section>
  )
}

/** Alle domeinen als tekst; het domein in `editing` staat in de editor. */
export function ReadingList({ editing, onEdit, onDone }: { editing: string | null; onEdit: (id: string) => void; onDone: () => void }) {
  const { plan } = usePlan()
  const root = useRef<HTMLDivElement>(null)
  const prev = useRef<string | null>(null)
  // Focus volgen (WCAG 2.4.3): naar de editor bij Bewerken, terug naar de Bewerken-knop bij Klaar.
  useEffect(() => {
    const before = prev.current
    prev.current = editing
    const el = root.current
    if (!el || before === editing) return
    if (editing) {
      // Via het data-attribuut, niet via de klassenaam: die is stijl en kan veranderen.
      const target = el.querySelector<HTMLElement>(
        `[data-editing-id="${CSS.escape(editing)}"] :is(input, [contenteditable="true"], textarea, button)`,
      )
      target?.focus()
    } else if (before) {
      el.querySelector<HTMLElement>(`[data-edit-id="${CSS.escape(before)}"]`)?.focus()
    }
  }, [editing])
  return (
    <div ref={root}>
      {plan.aspects.map((a, i) =>
        editing === a.id ? (
          <div key={a.id} className="read-editing" data-editing-id={a.id}>
            <DomainEditor aspect={a} index={i} count={plan.aspects.length} />
            <Button variant="primary" aria-label={t('reading.klaarVan', { titel: a.title || t('reading.naamloos') })} onClick={onDone}>
              {t('reading.klaar')}
            </Button>
          </div>
        ) : (
          <ReadSection key={a.id} aspect={a} onEdit={() => onEdit(a.id)} />
        ),
      )}
    </div>
  )
}

/**
 * Het plan als tekst, zonder Bewerken (#19, licentie in alleen-lezen). Openen en lezen blijven
 * altijd mogelijk (B-15); een knop die niets mag, zou misleiden.
 */
export function ReadOnlyList() {
  const { plan } = usePlan()
  return (
    <div>
      {plan.aspects.map((a) => (
        <ReadSection key={a.id} aspect={a} />
      ))}
    </div>
  )
}

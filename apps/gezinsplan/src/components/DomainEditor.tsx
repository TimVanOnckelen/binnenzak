import { Button, TextField } from '@binnenzak/ui'
import { t } from '../i18n'
import { FiMoreHorizontal } from 'react-icons/fi'
import type { Detail, LifeAspect } from '../types'
import { COLORS } from '../constants'
import { findAspect, moveItem, newAspect, newSection, stripHtml } from '../model'
import { useAddPoint } from './useAddPoint'
import { usePlan } from './PlanContext'
import { RichText } from './RichText'
import { Menu } from './Menu'

const SUB_COLORS = ['#FF8C8C', '#7FDDD4', '#7CCBE6', '#FFC08C', '#BFE6DC', '#F9E79F', '#D2B4DE', '#AED6F1']

export function ColorSwatches({ aspect, palette }: { aspect: LifeAspect; palette: string[] }) {
  const { update } = usePlan()
  return (
    <Menu
      className="swatch-btn"
      ariaLabel={`Kleur van ${aspect.title || 'domein'}`}
      align="left"
      label={<span className="swatch" style={{ background: aspect.color }} />}
      items={palette.map((c, i) => ({
        label: ['Rood', 'Turkoois', 'Blauw', 'Zalm', 'Mint', 'Geel', 'Paars', 'Hemelsblauw'][i] ?? c,
        onSelect: () => update((d) => {
          const f = findAspect(d, aspect.id)
          if (f) f.aspect.color = c
        }),
      }))}
    />
  )
}

export function DomainEditor({
  aspect,
  index,
  count,
  isSub = false,
  showTitle = true,
}: {
  aspect: LifeAspect
  index: number
  count: number
  isSub?: boolean
  showTitle?: boolean
}) {
  const { update, notify } = usePlan()
  const addPoint = useAddPoint()

  const remove = () => {
    update((d) => {
      const f = findAspect(d, aspect.id)
      if (f) f.list.splice(f.list.indexOf(f.aspect), 1)
    })
    notify(t('domainEditor.domeinVerwijderd', { titel: aspect.title || t('domainEditor.domein') }))
  }

  const addSub = () => {
    const sub = newAspect('', SUB_COLORS[(aspect.subAspects?.length ?? 0) % SUB_COLORS.length], [''])
    update((d) => {
      const f = findAspect(d, aspect.id)
      if (f) f.aspect.subAspects = [...(f.aspect.subAspects ?? []), sub]
    })
    requestAnimationFrame(() => document.getElementById(`title-${sub.id}`)?.focus())
  }

  return (
    <section className={isSub ? 'domain domain-sub' : 'domain'} id={`domain-${aspect.id}`} aria-label={aspect.title || t('domainEditor.domeinFallback')}>
      {showTitle && (
        <header className="domain-head">
          <ColorSwatches aspect={aspect} palette={isSub ? SUB_COLORS : COLORS} />
          <TextField
            id={`title-${aspect.id}`}
            label={isSub ? t('domainEditor.naamVanOnderdeel') : t('domainEditor.naamVanDomein')}
            labelHidden
            bare
            wrapperClassName="domain-title-field"
            className="domain-title"
            autoComplete="off"
            value={aspect.title}
            placeholder={isSub ? t('domainEditor.naamVanOnderdeel') : t('domainEditor.naamVanDomein')}
            onChange={(e) => {
              const title = e.target.value
              update((d) => {
                const f = findAspect(d, aspect.id)
                if (f) f.aspect.title = title
              }, `title-${aspect.id}`)
            }}
          />
          <Menu
            ariaLabel="Meer acties"
            variant="icon"
            label={<FiMoreHorizontal aria-hidden />}
            items={[
              { label: t('domainEditor.naarBoven'), disabled: index === 0, onSelect: () => update((d) => { const f = findAspect(d, aspect.id); if (f) moveItem(f.list, index, -1) }) },
              { label: t('domainEditor.naarBeneden'), disabled: index === count - 1, onSelect: () => update((d) => { const f = findAspect(d, aspect.id); if (f) moveItem(f.list, index, 1) }) },
              ...(isSub ? [] : [{ label: t('domainEditor.onderdeelToevoegen'), onSelect: addSub }]),
              { label: isSub ? 'Onderdeel verwijderen' : 'Domein verwijderen', danger: true, separatorBefore: true, onSelect: remove },
            ]}
          />
        </header>
      )}

      {aspect.details.length > 0 && (
        <ol className="points">
          {aspect.details.map((detail, i) => (
            <PointItem key={detail.id} aspectId={aspect.id} detail={detail} index={i} count={aspect.details.length} />
          ))}
        </ol>
      )}

      <div className="domain-actions">
        <Button variant="link" onClick={() => addPoint(aspect.id)}>
          {t('domainEditor.punt')}</Button>
        {!isSub && (
          <Button variant="link-muted" onClick={addSub}>
            {t('domainEditor.onderdeel')}</Button>
        )}
      </div>

      {!isSub &&
        aspect.subAspects?.map((sub, i) => (
          <DomainEditor key={sub.id} aspect={sub} index={i} count={aspect.subAspects!.length} isSub />
        ))}
    </section>
  )
}

function PointItem({ aspectId, detail, index, count }: { aspectId: string; detail: Detail; index: number; count: number }) {
  const { update, focusId, setFocusId, notify } = usePlan()
  const addPoint = useAddPoint()
  const sameRow = index > 0 && detail.startNewRow === false

  const edit = (recipe: (d: Detail) => void, key?: string) =>
    update((draft) => {
      const d = findAspect(draft, aspectId)?.aspect.details.find((x) => x.id === detail.id)
      if (d) recipe(d)
    }, key)

  return (
    <li className={`point ${sameRow ? 'point-same-row' : ''}`}>
      <div className="point-body">
        <RichText
          value={detail.content}
          placeholder={t('domainEditor.typHierEnterVoorEen')}
          autoFocus={focusId === detail.id}
          onDone={() => focusId === detail.id && setFocusId(null)}
          onEnterAtEnd={() => addPoint(aspectId, '', index)}
          onChange={(html) => edit((d) => { d.content = html }, `point-${detail.id}`)}
        />
        {detail.sections && detail.sections.length > 0 && (
          <div className="columns">
            {detail.sections.map((section) => (
              <div className="column" key={section.id}>
                <div className="column-head">
                  <TextField
                    label={t('domainEditor.titelVanKolom')}
                    labelHidden
                    bare
                    wrapperClassName="column-title-field"
                    className="column-title"
                    autoComplete="off"
                    value={section.title}
                    onChange={(e) => {
                      const title = e.target.value
                      edit((d) => { const s = d.sections?.find((x) => x.id === section.id); if (s) s.title = title }, `col-${section.id}`)
                    }}
                  />
                  <Button variant="icon" small
                    aria-label={t('domainEditor.kolomVerwijderen', { titel: section.title })}
                    onClick={() => edit((d) => { d.sections = d.sections?.filter((x) => x.id !== section.id) })}
                  >
                    ×
                  </Button>
                </div>
                <RichText
                  value={section.content}
                  placeholder={t('domainEditor.inhoud')}
                  onChange={(html) => edit((d) => { const s = d.sections?.find((x) => x.id === section.id); if (s) s.content = html }, `colc-${section.id}`)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
      <Menu
        ariaLabel="Acties voor dit punt"
        variant="icon"
        className="point-menu"
        label={<FiMoreHorizontal aria-hidden />}
        items={[
          ...(index > 0
            ? [{ label: sameRow ? 'Op een eigen rij zetten' : 'Naast vorige punt zetten', onSelect: () => edit((d) => { d.startNewRow = sameRow ? true : false }) }]
            : []),
          { label: t('domainEditor.kolomToevoegen'), onSelect: () => edit((d) => { d.sections = [...(d.sections ?? []), newSection()] }) },
          { label: t('domainEditor.naarBoven'), disabled: index === 0, separatorBefore: true, onSelect: () => update((dr) => { const f = findAspect(dr, aspectId); if (f) moveItem(f.aspect.details, index, -1) }) },
          { label: t('domainEditor.naarBeneden'), disabled: index === count - 1, onSelect: () => update((dr) => { const f = findAspect(dr, aspectId); if (f) moveItem(f.aspect.details, index, 1) }) },
          {
            label: t('domainEditor.verwijderen'),
            danger: true,
            separatorBefore: true,
            onSelect: () => {
              update((dr) => { const f = findAspect(dr, aspectId); if (f) f.aspect.details.splice(index, 1) })
              const text = stripHtml(detail.content)
              notify(text ? `Punt “${text.slice(0, 30)}${text.length > 30 ? '…' : ''}” verwijderd` : 'Punt verwijderd')
            },
          },
        ]}
      />
    </li>
  )
}

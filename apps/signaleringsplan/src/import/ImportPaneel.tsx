/*
 * De voorvertoning van de import uit Word (#193): het voorstel naast de originele tekst, in een
 * modaal venster. Pas na "Voorstel overnemen" ontstaat er een plan; annuleren gooit alles weg.
 *
 * Toegankelijkheid: een echte <dialog> (showModal houdt de focus binnen, Escape annuleert), de
 * focus start op de titel, beide kolommen zijn met Tab te bereiken en met de pijltjes te
 * scrollen (tabIndex 0 met een naam), en de kleur van een fase staat ook als woord. Alle inhoud
 * staat als React-tekst, nooit als HTML (spec §10 punt 1).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { randomId } from '@binnenzak/core'
import { t } from '../i18n'
import { LIJSTEN, type SignaleringsplanPayload } from '../format/types'
import { naarPlan, type Voorstel } from './voorstel'

export interface ImportPaneelProps {
  voorstel: Voorstel
  onOvernemen: (plan: SignaleringsplanPayload) => void
  onAnnuleren: () => void
}

export function ImportPaneel({ voorstel, onOvernemen, onAnnuleren }: ImportPaneelProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titel = useRef<HTMLHeadingElement>(null)
  const meldingRef = useRef<HTMLParagraphElement>(null)
  const ids = { titel: useId(), uitleg: useId(), origineel: useId(), voorstel: useId(), melding: useId() }
  const [metNiet, setMetNiet] = useState(voorstel.nietIngedeeld.length > 0)
  const uitkomst = useMemo(
    () => naarPlan(voorstel, metNiet, { nietIngedeeldNaam: t('import.nietIngedeeldNaam'), nietIngedeeldOmschrijving: t('import.nietIngedeeldOmschrijving') }, randomId),
    [voorstel, metNiet],
  )

  useEffect(() => {
    const d = ref.current
    if (!d) return
    // jsdom kent showModal niet overal; de browser wel.
    if (typeof d.showModal === 'function') d.showModal()
    else d.setAttribute('open', '')
    titel.current?.focus()
  }, [])

  const melding =
    uitkomst.soort === 'teVeel' ? t('import.teVeel') : uitkomst.soort === 'leeg' ? t('import.teWeinig') : voorstel.fasen.length === 0 ? t('import.geenFasen') : null
  const mag = uitkomst.soort === 'plan'

  return (
    <dialog
      ref={ref}
      className="info import-dialog"
      aria-modal="true"
      aria-labelledby={ids.titel}
      aria-describedby={ids.uitleg}
      onCancel={(e) => {
        e.preventDefault()
        onAnnuleren()
      }}
    >
      <div className="info-body">
        <h2 id={ids.titel} ref={titel} tabIndex={-1}>{t('import.titel')}</h2>
        <p id={ids.uitleg}>{t('import.uitleg')}</p>
        <div className="import-kolommen">
          <section className="import-kolom" tabIndex={0} aria-labelledby={ids.origineel}>
            <h3 id={ids.origineel}>{t('import.origineel')}</h3>
            <p className="field-hint">{t('import.origineelUitleg')}</p>
            {voorstel.origineel.map((regel, i) => (
              <p key={i}>{regel}</p>
            ))}
          </section>
          <section className="import-kolom" tabIndex={0} aria-labelledby={ids.voorstel}>
            <h3 id={ids.voorstel}>{t('import.voorstel')}</h3>
            {voorstel.fasen.length > 0 && (
              <>
                <h4>{t('import.fasen')}</h4>
                {voorstel.fasen.map((fase, i) => (
                  <div key={i} className="import-fase">
                    <h5 style={{ margin: 0 }}>{fase.naam}</h5>
                    <p className="field-hint">{t('import.toon', { toon: t(`editor.toon.${fase.toon}`).toLowerCase() })}</p>
                    {fase.omschrijving && <p>{fase.omschrijving}</p>}
                    {LIJSTEN.map(
                      (lijst) =>
                        fase[lijst].length > 0 && (
                          <div key={lijst}>
                            <p><strong>{t(`editor.lijst.${lijst}`)}</strong></p>
                            <ul>
                              {fase[lijst].map((tekst, j) => (
                                <li key={j}>{tekst}</li>
                              ))}
                            </ul>
                          </div>
                        ),
                    )}
                  </div>
                ))}
              </>
            )}
            {voorstel.contacten.length > 0 && (
              <>
                <h4>{t('import.contacten')}</h4>
                <ul>
                  {voorstel.contacten.map((c, i) => (
                    <li key={i}>{[c.rol, c.naam, c.telefoon, c.wanneer].filter(Boolean).join(' · ')}</li>
                  ))}
                </ul>
              </>
            )}
            {voorstel.nietIngedeeld.length > 0 && (
              <>
                <h4>{t('import.nietIngedeeld')}</h4>
                <p className="field-hint">{t('import.nietIngedeeldUitleg')}</p>
                <ul>
                  {voorstel.nietIngedeeld.map((tekst, i) => (
                    <li key={i}>{tekst}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
        {voorstel.nietIngedeeld.length > 0 && (
          <label className="import-keuze">
            <input type="checkbox" checked={metNiet} onChange={(e) => setMetNiet(e.target.checked)} />
            <span>{t('import.metNiet')}</span>
          </label>
        )}
        {/* De live region staat er altijd (nooit hidden of display:none); alleen de tekst verandert, zodat schermlezers de wijziging voorlezen. Zonder tekst haalt de class alleen de opmaak weg. */}
        <p id={ids.melding} ref={meldingRef} tabIndex={-1} className={melding ? 'import-melding' : 'import-melding import-melding-leeg'} role="status">{melding}</p>
        <div className="confirm-acties">
          {/* aria-disabled in plaats van disabled: de focus blijft op de knop, en de melding hierboven legt uit waarom. */}
          <button
            type="button"
            className="btn btn-ink"
            aria-disabled={!mag}
            aria-describedby={mag ? undefined : ids.melding}
            onClick={() => {
              if (uitkomst.soort === 'plan') onOvernemen(uitkomst.plan)
              else meldingRef.current?.focus()
            }}
          >
            {t('import.overnemen')}
          </button>
          <button type="button" className="btn" onClick={onAnnuleren}>{t('import.annuleren')}</button>
        </div>
      </div>
    </dialog>
  )
}

/*
 * Het venster "PDF voor het dossier" (#184, spec signaleringsplan.md §5.3 en §5.4): papier, richting en de
 * drie vinkjes met de standaard van de dossier-PDF (achternaam, opgesteld door en contactgegevens aan). De keuzes staan
 * alleen in het geheugen van dit venster: nooit in het plan, de opslag of de geschiedenis (ADR-0007).
 *
 * De export werkt in elke licentiestate, ook alleen-lezen (B-15) en in de modus `shared`; ze maakt het
 * bestand in het geheugen en geeft het als download, zonder netwerkverzoek (ADR-0001). Een plan uit een
 * versleuteld bestand vraagt eerst een bevestiging (klare kopie, de tekst van "Toch onversleuteld bewaren"), en in
 * `shared` komt de waarschuwing voor de map Downloads daarbij, in één venster. Het resultaat gaat naar de live-regio's (WCAG 4.1.3).
 */
import { useEffect, useRef, useState } from 'react'
import { Checkbox, ConfirmDialog } from '@binnenzak/ui'
import { t } from '../i18n'
import type { SignaleringsplanPayload } from '../format/types'
import type { PlanMeta } from '../format/signaleringsplan'
import { confirmDownload, downloadBlob, type DownloadConfirmation } from '../export/download'
import { maakPlanPdf, pdfBestandsnaam, STANDAARD_PDF, type PdfInstelling } from './planPdf'

export interface PdfPaneelProps {
  plan: SignaleringsplanPayload
  meta: PlanMeta
  versleuteldeHerkomst: boolean
  shared?: boolean
  melding: (tone: 'info' | 'warning' | 'error', tekst: string) => void
  onSluiten: () => void
}

export function PdfPaneel({ plan, meta, versleuteldeHerkomst, shared = false, melding, onSluiten }: PdfPaneelProps) {
  const [instelling, setInstelling] = useState<PdfInstelling>(STANDAARD_PDF)
  const [bevestig, setBevestig] = useState(false)
  const titelRef = useRef<HTMLHeadingElement>(null)
  // WCAG 2.4.3: bij het openen naar de kop van het venster, bij sluiten terug naar de knop die het opende.
  const opener = useRef<HTMLElement | null>(null)
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    titelRef.current?.focus()
    return () => {
      const el = opener.current
      if (el?.isConnected) el.focus()
      else setTimeout(() => opener.current?.focus(), 0)
    }
  }, [])
  const kies = <K extends keyof PdfInstelling>(sleutel: K, waarde: PdfInstelling[K]) => setInstelling((i) => ({ ...i, [sleutel]: waarde }))

  /**
   * `confirmation`: de klik op "Toch downloaden" (#188). Waarom via downloadBlob: dat is de ene
   * downloadfunctie die in `shared` zonder bevestiging weigert (spec §5.4, fail closed). Een
   * weigering komt in de catch terecht, als de vaste foutmelding.
   */
  const maak = (confirmation?: DownloadConfirmation) => {
    try {
      const { bytes, replaced } = maakPlanPdf({ plan, meta, instelling })
      // Geen netwerk: een object-URL naar het geheugen, die downloadBlob daarna intrekt.
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), pdfBestandsnaam(plan.kop.voornaam, shared || versleuteldeHerkomst), { shared, confirmation })
      // Eén melding die alles zegt: een tweede melding zou de waarschuwing laten wegvallen (WCAG 4.1.3).
      if (replaced.length > 0) melding('warning', t('pdf.klaarVervangen'))
      else melding('info', t('pdf.klaar'))
    } catch {
      // Geen foutdetails in de melding: ze kunnen inhoud bevatten (ADR-0001).
      melding('error', t('pdf.mislukt'))
    }
  }
  const start = () => {
    // Eén bevestigingsvenster (WCAG 3.2.4) voor een versleutelde herkomst en/of een gedeeld toestel.
    if (shared || versleuteldeHerkomst) {
      setBevestig(true)
      return
    }
    maak()
  }

  return (
    <section className="editor-kaart afdruk-paneel" aria-labelledby="pdf-titel">
      <h2 id="pdf-titel" ref={titelRef} tabIndex={-1}>{t('pdf.titel')}</h2>
      <p className="editor-hint">{t('pdf.uitleg')}</p>
      <fieldset className="contact-fasen">
        <legend>{t('afdruk.papier')}</legend>
        {(['A4', 'A3'] as const).map((p) => (
          <label key={p} className="check">
            <input type="radio" name="pdf-papier" checked={instelling.papier === p} onChange={() => kies('papier', p)} />
            {p === 'A4' ? t('afdruk.papier.a4') : t('pdf.papier.a3')}
          </label>
        ))}
      </fieldset>
      <fieldset className="contact-fasen">
        <legend>{t('afdruk.richting')}</legend>
        {(['landscape', 'portrait'] as const).map((r) => (
          <label key={r} className="check">
            <input type="radio" name="pdf-richting" checked={instelling.richting === r} onChange={() => kies('richting', r)} />
            {r === 'landscape' ? t('afdruk.richting.liggend') : t('afdruk.richting.staand')}
          </label>
        ))}
      </fieldset>
      <fieldset className="contact-fasen">
        <legend>{t('afdruk.opties')}</legend>
        <Checkbox label={t('pdf.achternaam')} checked={instelling.achternaam} onChange={(e) => kies('achternaam', e.target.checked)} />
        <Checkbox label={t('pdf.opgesteldDoor')} checked={instelling.opgesteldDoor} onChange={(e) => kies('opgesteldDoor', e.target.checked)} />
        <Checkbox label={t('afdruk.contactgegevens')} checked={instelling.contactgegevens} onChange={(e) => kies('contactgegevens', e.target.checked)} />
      </fieldset>
      <div className="plan-acties">
        <button type="button" className="btn btn-ink" onClick={start}>{t('pdf.maken')}</button>
        <button type="button" className="btn" onClick={onSluiten}>{t('afdruk.sluiten')}</button>
      </div>
      <ConfirmDialog
        open={bevestig}
        texts={{
          title: shared ? t('download.sharedTitel') : t('pdf.versleuteldTitel'),
          description: [versleuteldeHerkomst && t('versleuteling.passphraseSavePlainConfirm'), shared && t('download.sharedTekst')].filter(Boolean).join(' '),
          // In `shared` letterlijk de knoppen van spec §5.4 ("Toch downloaden" en "Annuleren").
          confirm: shared ? t('download.tochDownloaden') : t('pdf.tochDownloaden'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setBevestig(false)}
        onConfirm={() => {
          setBevestig(false)
          maak(confirmDownload())
        }}
      />
    </section>
  )
}

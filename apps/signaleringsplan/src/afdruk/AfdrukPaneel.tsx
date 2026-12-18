/*
 * Het afdrukvenster van Signaleringsplan (#182): papier, richting, groter lettertype en de drie vinkjes
 * van spec §5.3. Alles staat alleen in het geheugen van dit onderdeel: niet in het plan, niet in
 * localStorage, niet in IndexedDB, ook niet buiten de modus `shared` (ADR-0007, spec §5.4). Bij elke
 * nieuwe afdruk staan de vinkjes weer uit.
 *
 * Een plan uit een versleuteld bestand vraagt eerst een bevestiging (spec §5.4 punt 1): afdrukken zet
 * het plan als klare tekst op papier of in een PDF. In de modus `shared` komt daar de waarschuwing bij
 * dat "Opslaan als PDF" een bestand in Downloads kan achterlaten (ADR-0007), in hetzelfde venster.
 * Dat laatste is een voorstel waar de PO nog op kan reageren.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { applyPageRule } from '@binnenzak/export'
import { Checkbox, ConfirmDialog } from '@binnenzak/ui'
import { t } from '../i18n'
import type { SignaleringsplanPayload } from '../format/types'
import { Afdruk } from './Afdruk'
import { bouwDocx, DOCX_BESTANDSNAAM, downloadBlob } from '../export/docx'
import { confirmDownload, type DownloadConfirmation } from '../export/download'
import { STANDAARD_AFDRUK, type AfdrukInstelling, type AfdrukKeuze } from './papier'

export interface AfdrukPaneelProps {
  plan: SignaleringsplanPayload
  /** Het plan kwam uit een versleuteld bestand (fail-closed vlag `encryptedOrigin`, spec §5.4). */
  versleuteldeHerkomst: boolean
  /** Modus `shared` (ADR-0007): vóór het afdrukken waarschuwen voor een pdf in Downloads (spec §5.4). */
  shared?: boolean
  melding: (tekst: string) => void
  onSluiten: () => void
}

export function AfdrukPaneel({ plan, versleuteldeHerkomst, shared = false, melding, onSluiten }: AfdrukPaneelProps) {
  const [instelling, setInstelling] = useState<AfdrukInstelling>(STANDAARD_AFDRUK)
  /** Bevat de instelling waarmee een afdruk loopt; null als er niet afgedrukt wordt. */
  const [lopend, setLopend] = useState<{ instelling: AfdrukInstelling; teller: number } | null>(null)
  const [klaar, setKlaar] = useState<AfdrukKeuze | null>(null)
  const [bevestig, setBevestig] = useState(false)
  const teller = useRef(0)
  const titelRef = useRef<HTMLHeadingElement>(null)
  // WCAG 2.4.3: bij het openen naar de kop van het paneel, bij sluiten terug naar de knop die het opende.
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
  const melder = useRef(melding)
  useEffect(() => {
    melder.current = melding
  })

  const kies = <K extends keyof AfdrukInstelling>(sleutel: K, waarde: AfdrukInstelling[K]) => setInstelling((i) => ({ ...i, [sleutel]: waarde }))

  const begin = () => {
    teller.current += 1
    setKlaar(null)
    setLopend({ instelling, teller: teller.current })
  }

  const start = () => {
    // aria-disabled (niet disabled) houdt de focus op de knop tijdens het afdrukken (WCAG 2.4.3, 2.4.7).
    if (lopend) return
    // Eén venster (WCAG 3.2.4) voor een versleutelde herkomst en/of een gedeeld toestel.
    if (shared || versleuteldeHerkomst) {
      setBevestig(true)
      return
    }
    begin()
  }

  /** #192: Word-export, lokaal. Zelfde bevestiging als bij de pdf voor een plan uit een versleuteld bestand. */
  const [docxBezig, setDocxBezig] = useState(false)
  const [bevestigDocx, setBevestigDocx] = useState(false)
  const startDocx = () => {
    if (docxBezig) return
    // #188: in `shared` ook de waarschuwing over Downloads (spec §5.4), in hetzelfde ene venster.
    if (shared || versleuteldeHerkomst) {
      setBevestigDocx(true)
      return
    }
    exporteerDocx()
  }
  /**
   * `confirmation`: de klik op "Toch downloaden" (#188). In `shared` weigert downloadBlob zonder,
   * en ze geldt voor precies deze ene download (spec §5.4, fail closed).
   */
  const exporteerDocx = (confirmation?: DownloadConfirmation) => {
    setDocxBezig(true)
    melder.current(t('docx.bezig'))
    // Dezelfde vinkjes als de pdf (spec §5.3): de Word-kopie bevat nooit meer persoonsgegevens dan de afdruk.
    bouwDocx(plan, { achternaam: instelling.achternaam, contactgegevens: instelling.contactgegevens })
      .then((blob) => {
        downloadBlob(blob, DOCX_BESTANDSNAAM, { shared, confirmation })
        melder.current(t('docx.klaar'))
      })
      // Bewust zonder de fout zelf: die kan inhoud bevatten (ADR-0001).
      .catch(() => melder.current(t('docx.mislukt')))
      .finally(() => setDocxBezig(false))
  }

  // Zodra het blad gemeten en opgebouwd is: papierformaat zetten (constructed stylesheet) en afdrukken.
  useEffect(() => {
    if (!lopend || !klaar) return
    if (klaar.melding === 'past-niet') melder.current(t('afdruk.pastNiet'))
    if (klaar.melding === 'te-veel-fasen') melder.current(t('afdruk.teVeelFasen'))
    const verwijderRegel = applyPageRule(lopend.instelling.papier, lopend.instelling.richting)
    let afgerond = false
    const na = () => {
      if (afgerond) return
      afgerond = true
      window.removeEventListener('afterprint', na)
      window.removeEventListener('focus', naFocus)
      window.clearTimeout(timer)
      verwijderRegel()
      setLopend(null)
      setKlaar(null)
    }
    // Waarom ook bij focus en na een minuut: iOS Safari en sommige WebViews sturen `afterprint` niet.
    const naFocus = () => window.setTimeout(na, 500)
    const timer = window.setTimeout(na, 60_000)
    window.addEventListener('afterprint', na)
    window.addEventListener('focus', naFocus)
    window.print()
    return () => {
      afgerond = true
      window.removeEventListener('afterprint', na)
      window.removeEventListener('focus', naFocus)
      window.clearTimeout(timer)
      verwijderRegel()
    }
  }, [lopend, klaar])

  return (
    <section className="editor-kaart afdruk-paneel" aria-labelledby="afdruk-titel">
      <h2 id="afdruk-titel" ref={titelRef} tabIndex={-1}>{t('afdruk.titel')}</h2>
      <p className="editor-hint">{t('afdruk.uitleg')}</p>
      <fieldset className="contact-fasen">
        <legend>{t('afdruk.papier')}</legend>
        {(['A4', 'A3'] as const).map((p) => (
          <label key={p} className="check">
            <input type="radio" name="afdruk-papier" checked={instelling.papier === p} onChange={() => kies('papier', p)} />
            {p === 'A4' ? t('afdruk.papier.a4') : t('afdruk.papier.a3')}
          </label>
        ))}
      </fieldset>
      <fieldset className="contact-fasen">
        <legend>{t('afdruk.richting')}</legend>
        {(['landscape', 'portrait'] as const).map((r) => (
          <label key={r} className="check">
            <input type="radio" name="afdruk-richting" checked={instelling.richting === r} onChange={() => kies('richting', r)} />
            {r === 'landscape' ? t('afdruk.richting.liggend') : t('afdruk.richting.staand')}
          </label>
        ))}
      </fieldset>
      <fieldset className="contact-fasen">
        <legend>{t('afdruk.opties')}</legend>
        <Checkbox label={t('afdruk.groter')} checked={instelling.groter} onChange={(e) => kies('groter', e.target.checked)} />
        <Checkbox label={t('afdruk.achternaam')} checked={instelling.achternaam} onChange={(e) => kies('achternaam', e.target.checked)} />
        <Checkbox label={t('afdruk.contactgegevens')} checked={instelling.contactgegevens} onChange={(e) => kies('contactgegevens', e.target.checked)} />
        <Checkbox label={t('afdruk.zwartWit')} checked={instelling.zwartWit === true} onChange={(e) => kies('zwartWit', e.target.checked)} />
      </fieldset>
      <div className="plan-acties">
        <button type="button" className="btn btn-ink" onClick={start} aria-disabled={lopend !== null}>{t('afdruk.afdrukken')}</button>
        {/* Ook in `shared` (#188): een download blijft in Downloads staan en de app kan ze niet wissen
            (ADR-0007), daarom eerst de waarschuwing van spec §5.4 en een neutrale bestandsnaam. */}
        <button type="button" className="btn" onClick={startDocx} aria-disabled={docxBezig} aria-describedby="docx-uitleg">{t('docx.knop')}</button>
        <button type="button" className="btn" onClick={onSluiten}>{t('afdruk.sluiten')}</button>
      </div>
      <p id="docx-uitleg" className="editor-hint">{t('docx.uitleg')}</p>
      <ConfirmDialog
        open={bevestig}
        texts={{
          title: t(shared ? 'pdf.sharedTitel' : 'pdf.versleuteldTitel'),
          description: [versleuteldeHerkomst && t('versleuteling.passphraseSavePlainConfirm'), shared && t('afdruk.sharedBevestig')].filter(Boolean).join(' '),
          confirm: t('afdruk.tochAfdrukken'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setBevestig(false)}
        onConfirm={() => {
          setBevestig(false)
          begin()
        }}
      />
      <ConfirmDialog
        open={bevestigDocx}
        texts={{
          title: shared ? t('download.sharedTitel') : t('pdf.versleuteldTitel'),
          description: [versleuteldeHerkomst && t('versleuteling.passphraseSavePlainConfirm'), shared && t('download.sharedTekst')].filter(Boolean).join(' '),
          confirm: shared ? t('download.tochDownloaden') : t('docx.tochExporteren'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setBevestigDocx(false)}
        onConfirm={() => {
          setBevestigDocx(false)
          exporteerDocx(confirmDownload())
        }}
      />
      {/* Een portal naast `.app`: op papier is de hele app verborgen en alleen het blad zichtbaar (app.css). */}
      {lopend && createPortal(<Afdruk key={lopend.teller} plan={plan} instelling={lopend.instelling} onKlaar={setKlaar} />, document.body)}
    </section>
  )
}

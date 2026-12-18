/*
 * Het afdrukvenster van Signaleringsplan (#182): papier, richting, groter lettertype en de drie vinkjes
 * van spec §5.3. Alles staat alleen in het geheugen van dit onderdeel: niet in het plan, niet in
 * localStorage, niet in IndexedDB, ook niet buiten de modus `shared` (ADR-0007, spec §5.4). Bij elke
 * nieuwe afdruk staan de vinkjes weer uit.
 *
 * Een plan uit een versleuteld bestand vraagt eerst dezelfde bevestiging als "Toch onversleuteld
 * bewaren" (spec §5.4 punt 1): afdrukken zet het plan als klare tekst op papier of in een PDF.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { applyPageRule } from '@binnenzak/export'
import { Checkbox } from '@binnenzak/ui'
import { t } from '../i18n'
import type { SignaleringsplanPayload } from '../format/types'
import { Afdruk } from './Afdruk'
import { STANDAARD_AFDRUK, type AfdrukInstelling, type AfdrukKeuze } from './papier'

export interface AfdrukPaneelProps {
  plan: SignaleringsplanPayload
  /** Het plan kwam uit een versleuteld bestand (fail-closed vlag `encryptedOrigin`, spec §5.4). */
  versleuteldeHerkomst: boolean
  melding: (tekst: string) => void
  onSluiten: () => void
}

export function AfdrukPaneel({ plan, versleuteldeHerkomst, melding, onSluiten }: AfdrukPaneelProps) {
  const [instelling, setInstelling] = useState<AfdrukInstelling>(STANDAARD_AFDRUK)
  /** Bevat de instelling waarmee een afdruk loopt; null als er niet afgedrukt wordt. */
  const [lopend, setLopend] = useState<{ instelling: AfdrukInstelling; teller: number } | null>(null)
  const [klaar, setKlaar] = useState<AfdrukKeuze | null>(null)
  const teller = useRef(0)
  const melder = useRef(melding)
  useEffect(() => {
    melder.current = melding
  })

  const kies = <K extends keyof AfdrukInstelling>(sleutel: K, waarde: AfdrukInstelling[K]) => setInstelling((i) => ({ ...i, [sleutel]: waarde }))

  const start = () => {
    // aria-disabled (niet disabled) houdt de focus op de knop tijdens het afdrukken (WCAG 2.4.3, 2.4.7).
    if (lopend) return
    if (versleuteldeHerkomst && !window.confirm(t('versleuteling.passphraseSavePlainConfirm'))) return
    teller.current += 1
    setKlaar(null)
    setLopend({ instelling, teller: teller.current })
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
      <h2 id="afdruk-titel">{t('afdruk.titel')}</h2>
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
      </fieldset>
      <div className="plan-acties">
        <button type="button" className="btn btn-ink" onClick={start} aria-disabled={lopend !== null}>{t('afdruk.afdrukken')}</button>
        <button type="button" className="btn" onClick={onSluiten}>{t('afdruk.sluiten')}</button>
      </div>
      {/* Een portal naast `.app`: op papier is de hele app verborgen en alleen het blad zichtbaar (app.css). */}
      {lopend && createPortal(<Afdruk key={lopend.teller} plan={plan} instelling={lopend.instelling} onKlaar={setKlaar} />, document.body)}
    </section>
  )
}

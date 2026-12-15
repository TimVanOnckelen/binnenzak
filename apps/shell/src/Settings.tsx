/*
 * Instellingen van de shell (#106, shell.md §6). Geen inhoud en geen persoonsgegevens.
 *
 * - Thema: licht, donker of zoals het toestel, via data-theme op <html> en de tokens.
 * - Standaardopslag: tot #22 alleen "Op dit toestel". In `shared` een uitgeschakeld veld met uitleg
 *   (B-01): de organisatie bepaalt dat er niets lokaal blijft.
 * - Gebruik: toont de keuze van het kiesscherm (#107). Overschakelen naar de organisatie komt met
 *   #21 en is tot dan uitgeschakeld met "binnenkort".
 * - Alles wissen op dit toestel: bevestiging, dan wipeOrigin (shell.md §2.5).
 *
 * Een native <dialog> met showModal: focusval, Escape en de inerte achtergrond komen van de browser.
 * Geen route: de shell heeft geen client-side routes (shell.md §1.1).
 */
import { useEffect, useId, useRef, useState } from 'react'
import type { DeviceMode, SettingsStore, Thema, WipeResult } from '@binnenzak/core'
import { Button } from '@binnenzak/ui'
import { t } from './i18n'
import { applyTheme } from './theme'

export interface SettingsProps {
  open: boolean
  onClose: () => void
  mode: DeviceMode
  settings: SettingsStore
  /** Na het wissen, met het resultaat: de shell beslist zelf wat ze daarna toont (App.tsx). */
  onWiped: (result: WipeResult) => void
  wipe: () => Promise<WipeResult>
  /** Injecteerbaar voor tests; standaard window.confirm, zoals in Gezinsplan. */
  confirm?: (message: string) => boolean
}

const GEBRUIK_TEKST = {
  gratis: 'shell.inst.gebruikGratis',
  organisatie: 'shell.inst.gebruikOrganisatie',
} as const

const THEMAS: readonly { value: Thema; key: string }[] = [
  { value: 'licht', key: 'shell.inst.themaLicht' },
  { value: 'donker', key: 'shell.inst.themaDonker' },
  { value: 'systeem', key: 'shell.inst.themaSysteem' },
]

export function Settings({ open, onClose, mode, settings, onWiped, wipe, confirm = (m) => window.confirm(m) }: SettingsProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const shared = mode !== 'personal'
  const [thema, setThema] = useState<Thema>(() => settings.get('thema') ?? 'systeem')
  const [opslag, setOpslag] = useState(() => settings.get('opslag') ?? 'toestel')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  // Een ref naast de state: een tweede klik in dezelfde render-tik ziet de state nog niet.
  const busyRef = useRef(false)
  const wipeButton = useRef<HTMLButtonElement>(null)
  // Bij elke weergave gelezen, niet bij de mount: de keuze kan later gemaakt zijn (kiesscherm), en
  // na "Alles wissen" is ze weer niet gezet.
  const gebruik = settings.get('gebruik')

  useEffect(() => {
    const d = ref.current
    if (!d) return
    // jsdom kent showModal niet overal; de browser wel.
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  const chooseThema = (value: Thema) => {
    setThema(value)
    settings.set('thema', value)
    applyTheme(value)
  }

  const chooseOpslag = () => {
    // In `shared` is het veld uitgeschakeld; settings schrijft daar bovendien nooit (dubbele grens).
    if (shared) return
    setOpslag('toestel')
    settings.set('opslag', 'toestel')
  }

  const wipeAll = async () => {
    // aria-disabled blokkeert geen klik of Enter: de bewaking zit hier.
    if (busyRef.current) return
    if (!confirm(t('shell.inst.wissenBevestig'))) return
    busyRef.current = true
    setBusy(true)
    setStatus(t('shell.inst.wissenBezig'))
    let result: WipeResult
    try {
      result = await wipe()
    } catch {
      result = { ok: false, failed: ['indexeddb'] }
    }
    // Wat in het geheugen staat, hoort bij wat net gewist werd: terug naar de standaard.
    settings.reset()
    setThema('systeem')
    setOpslag('toestel')
    applyTheme('systeem')
    // Een vaste tekst: nooit een databasenaam of een foutboodschap (ADR-0001).
    setStatus(result.ok ? t('shell.inst.wissenGelukt') : t('shell.inst.wissenMislukt'))
    busyRef.current = false
    setBusy(false)
    onWiped(result)
    // Vangnet: is de focus toch uit de dialoog gevallen (bv. door de native confirm), zet ze terug
    // op de knop, zodat een toetsenbord- of schermlezergebruiker niet opnieuw moet tabben (WCAG 2.4.3).
    const d = ref.current
    if (d && !d.contains(document.activeElement)) wipeButton.current?.focus()
  }

  return (
    <dialog ref={ref} className="settings" aria-labelledby={`${id}-titel`} onClose={onClose}>
      <div className="settings-head">
        <h2 id={`${id}-titel`}>{t('shell.inst.titel')}</h2>
        <Button variant="icon" aria-label={t('shell.inst.sluiten')} onClick={onClose}>
          ×
        </Button>
      </div>

      <fieldset className="settings-group">
        <legend>{t('shell.inst.thema')}</legend>
        {THEMAS.map((th) => (
          <label key={th.value} className="settings-choice">
            <input type="radio" name={`${id}-thema`} value={th.value} checked={thema === th.value} onChange={() => chooseThema(th.value)} />
            {t(th.key)}
          </label>
        ))}
        {shared && <p className="hint">{t('shell.inst.themaGedeeld')}</p>}
      </fieldset>

      <fieldset className="settings-group" disabled={shared} aria-describedby={`${id}-opslag-uitleg`}>
        <legend>{t('shell.inst.opslag')}</legend>
        <label className="settings-choice">
          <input
            type="radio"
            name={`${id}-opslag`}
            value="toestel"
            checked={!shared && opslag === 'toestel'}
            onChange={chooseOpslag}
            // Er is tot #22 maar één waarde, die standaard al gekozen is: een klik op de gekozen knop
            // geeft geen change-event, maar is wel een bewuste keuze die bewaard moet blijven.
            onClick={chooseOpslag}
          />
          {t('shell.inst.opslagToestel')}
        </label>
        <p className="hint" id={`${id}-opslag-uitleg`}>
          {shared ? t('shell.inst.opslagGedeeld') : t('shell.inst.opslagUitleg')}
        </p>
      </fieldset>

      <section className="settings-group" aria-labelledby={`${id}-gebruik`}>
        <h3 id={`${id}-gebruik`}>{t('shell.inst.gebruik')}</h3>
        <p>{t(gebruik ? GEBRUIK_TEKST[gebruik] : 'shell.inst.gebruikGeen')}</p>
        <p className="settings-soon">
          <Button disabled>{t('shell.inst.organisatie')}</Button> <span>{t('shell.inst.binnenkort')}</span>
        </p>
      </section>

      <section className="settings-group" aria-labelledby={`${id}-wissen`}>
        <h3 id={`${id}-wissen`}>{t('shell.inst.wissen')}</h3>
        <p className="hint" id={`${id}-wissen-uitleg`}>
          {t('shell.inst.wissenUitleg')}
        </p>
        {/* aria-disabled en niet disabled: een uitgeschakelde knop verliest de focus, en die komt na het
            wissen niet terug (WCAG 2.4.3, 2.4.11). ui.css stijlt [aria-disabled="true"]. */}
        <Button
          ref={wipeButton}
          variant="danger"
          onClick={() => void wipeAll()}
          aria-disabled={busy || undefined}
          aria-describedby={`${id}-wissen-uitleg`}
        >
          {t('shell.inst.wissen')}
        </Button>
        <p className="settings-status" role="status">
          {status}
        </p>
      </section>
    </dialog>
  )
}

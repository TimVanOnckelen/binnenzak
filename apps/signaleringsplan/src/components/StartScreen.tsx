/*
 * Het startscherm van Signaleringsplan (#178, startscherm.md §1 tot en met §3, spec §5.1). De
 * weergave is StartScreenView uit @binnenzak/ui (#174); hier staan de teksten en de regels.
 *
 * Privacy:
 * - "Verder met je laatste plan" bestaat alleen in `personal` en als er een bruikbare verwijzing is.
 *   In `shared` filtert StartScreenView `last` zelf weg (ADR-0007), en wij geven er ook geen.
 * - De titel (de voornaam) staat alleen als zichtbare tekst in de knop; nooit in `title`,
 *   `aria-describedby` of `document.title` (spec §5.1: de tabtitel blijft "Signaleringsplan · binnenzak").
 * - De overdracht vanuit de launcher komt met #186; die teksten tonen we dus nooit.
 */
import type { ReactNode } from 'react'
import { StartScreenView } from '@binnenzak/ui'
import type { LastPlan } from '@binnenzak/core'
import { t } from '../i18n'

export interface StartScreenProps {
  shared: boolean
  /** Genegeerd in `shared`. */
  lastPlan: LastPlan | null
  /** Een niet-bruikbare verwijzing werd net weggehaald: zeg dat. */
  lastPlanGone?: boolean
  onNew: () => void
  onOpen: () => void
  onExample: () => void
  onContinue: () => void
  onClearList: () => void
  onPrivacy: () => void
  /** Nieuw plan en voorbeeld kunnen (standaard ja). Nee in licentie-readonly (#187, B-15); openen blijft. */
  canCreate?: boolean
  /** Extra acties onder de keuzes (passkey, diagnose, het plan van dit tabblad). */
  children?: ReactNode
}

const formatTimestamp = (iso: string) => {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long', timeStyle: 'short' }).format(d) : ''
}

export function StartScreen({ shared, lastPlan, children, ...rest }: StartScreenProps) {
  const last = shared ? null : lastPlan
  const detail = last ? t('start.verderDetail', { titel: last.title || t('app.naamloos'), tijdstip: formatTimestamp(last.at) }) : ''
  return (
    <StartScreenView
      {...rest}
      shared={shared}
      last={last ? { detail } : null}
      texts={{
        panel: t('start.paneel'),
        label: t('start.label'),
        heading: t('start.kop'),
        intro: t('start.uitleg'),
        // Geen "Terug naar je plan": het startscherm verschijnt hier alleen zonder open plan.
        back: '',
        title: t('start.titel'),
        // De overdracht vanuit de launcher komt met #186; StartScreenView toont deze dan niet.
        handoffGone: '',
        handoffRemoved: '',
        handoffRemoveFailed: '',
        handoffRemove: '',
        continueFailed: t('start.verderMislukt'),
        choices: t('start.keuzes'),
        continue: t('start.verder'),
        // Dezelfde woorden als de knoppen in de actiebalk, zodat de keuze overal gelijk heet.
        newPlan: t('app.nieuwPlan'),
        open: t('app.openen'),
        example: t('start.voorbeeld'),
        recent: t('start.eerder'),
        clearList: t('start.lijstWissen'),
        badgeTabOnly: t('opslag.tabblad'),
        badgeDevice: t('opslag.toestel'),
        badgeSharedStatus: t('start.badgeGedeeld'),
        badgeNotSaved: t('start.badgeNietsOnline'),
        badgeTitle: t('start.badgeTitel'),
        rulesTitle: t('start.regels.titel'),
        storageSentence: t('start.opslagZin'),
        rules: shared ? [t('start.regels.gedeeld.1'), t('start.regels.gedeeld.2'), t('start.regels.gedeeld.3')] : [],
      }}
    >
      {children}
    </StartScreenView>
  )
}

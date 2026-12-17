/*
 * Het startscherm van Gezinsplan (#104, spec startscherm §1 tot en met §3, B-09). De weergave
 * staat sinds #174 in @binnenzak/ui (StartScreenView); hier staan de teksten en de regels per
 * soort opslag. "Verder met je laatste plan" bestaat alleen als er een bruikbare verwijzing is, en
 * nooit op een gedeeld toestel. De titel staat alleen als zichtbare tekst in de knop: nooit in
 * `title`, `aria-describedby` of `document.title` (spec §2).
 */
import { StartScreenView } from '@binnenzak/ui'
import { getLocale, t } from '../i18n'
import type { LastPlan } from '../recentPlans'

/** Waar het plan staat; bepaalt welke drie regels er komen (spec §3). */
export type StorageKind = 'lokaal' | 'cloud' | 'gedeeld'

export interface StartScreenProps {
  storage: StorageKind
  /** Alleen voor `gedeeld`: de inactiviteitsduur in de tekst. */
  idleMinutes?: number
  /** Genegeerd bij `gedeeld`. */
  lastPlan: LastPlan | null
  /** Een niet-bruikbare verwijzing werd net weggehaald: zeg dat. */
  lastPlanGone?: boolean
  /**
   * De launcher gaf een plan door dat niet meer op dit toestel staat (#106, shell.md §2.3).
   * `weg`: melding en de keuze om de verwijzing te verwijderen; `verwijderd` of `mislukt`: het
   * resultaat van die keuze. Nooit een titel of ID in de tekst.
   */
  handoffGone?: 'weg' | 'verwijderd' | 'mislukt'
  onForgetHandoff?: () => void
  /** Nieuw en voorbeeld zijn uit (bv. licentie in alleen-lezen). */
  canCreate?: boolean
  /** "Terug naar je plan": alleen als er een plan open is. */
  onBack?: () => void
  onNew: () => void
  onOpen: () => void
  onExample: () => void
  onContinue: () => void
  onClearList: () => void
  /** Opent de privacyverklaring vanuit de opslagbadge. */
  onPrivacy?: () => void
}

const formatTimestamp = (iso: string) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso))

/** De drie regels per soort, als aparte aanroepen zodat elke sleutel letterlijk in de code staat. */
function rules(storage: StorageKind, idleMinutes: number): string[] {
  if (storage === 'gedeeld') {
    return [
      t('start.regels.gedeeld.1'),
      t('start.regels.gedeeld.2'),
      t('start.regels.gedeeld.3', { duur: t('melding.minuten', { n: idleMinutes }) }),
    ]
  }
  if (storage === 'cloud') {
    return [t('start.regels.cloud.1'), t('start.regels.cloud.2'), t('start.regels.cloud.3')]
  }
  return [t('start.regels.lokaal.1'), t('start.regels.lokaal.2'), t('start.regels.lokaal.3')]
}

export function StartScreen({ storage, idleMinutes = 15, lastPlan, ...rest }: StartScreenProps) {
  const shared = storage === 'gedeeld'
  const last = shared ? null : lastPlan
  const detail = last
    ? last.title
      ? t('start.verderDetail', { titel: last.title, tijdstip: formatTimestamp(last.at) })
      : t('start.verderDetailZonderTitel', { tijdstip: formatTimestamp(last.at) })
    : ''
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
        back: t('start.terug'),
        title: t('start.titel'),
        handoffGone: t('start.overdrachtWeg'),
        handoffRemoved: t('start.overdrachtVerwijderd'),
        handoffRemoveFailed: t('start.overdrachtVerwijderenMislukt'),
        handoffRemove: t('start.overdrachtVerwijderen'),
        continueFailed: t('start.verderMislukt'),
        choices: t('start.keuzes'),
        continue: t('start.verder'),
        newPlan: t('start.nieuw'),
        open: t('start.openen'),
        example: t('start.voorbeeld'),
        recent: t('start.eerder'),
        clearList: t('start.lijstWissen'),
        badgeTabOnly: t('melding.badgeTabOnly'),
        badgeDevice: t('melding.badgeDevice'),
        badgeSharedStatus: t('melding.badgeSharedStatus'),
        badgeNotSaved: t('melding.badgeNotSaved'),
        badgeTitle: t('storageBadge.erWordtNietsOnlineBewaard'),
        rulesTitle: t('start.regels.titel'),
        storageSentence: t('start.opslagZin'),
        rules: shared ? rules(storage, idleMinutes) : [],
      }}
    />
  )
}

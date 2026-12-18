import type { RefObject } from 'react'
import { CommentsPanelView, type CommentsPanelTexts } from '@binnenzak/ui'
import type { Comment, HistoryEntry } from '@binnenzak/core'
import { formatDate, formatTime, t } from '../i18n'
import type { FamilyPlan } from '../types'
import { nodeLabels } from '../format/gezinsplan'

/*
 * Zijpaneel met opmerkingen en geschiedenis (#24, architectuur §6.4 laag 1). De weergave staat
 * sinds #178 in @binnenzak/ui (CommentsPanelView, B-61); hier staan alleen de teksten van
 * Gezinsplan en welke onderdelen van het plan een opmerking kunnen krijgen.
 */

export interface CommentsPanelProps {
  plan: FamilyPlan
  comments: Comment[]
  history: HistoryEntry[]
  author: string | null
  readOnly: boolean
  /** Gedeeld toestel (ADR-0007): het plan, en dus ook de naam, blijft alleen in het geheugen. */
  shared: boolean
  /** Knop die het paneel opende; krijgt de focus terug bij sluiten (WCAG 2.4.3). */
  returnFocusRef?: RefObject<HTMLElement | null>
  /** Alleen voor tests: start met het filter op openstaande opmerkingen. */
  initialOnlyOpen?: boolean
  onAuthor: (name: string) => void
  onAdd: (nodeId: string, text: string) => void
  onResolve: (id: string, resolved: boolean) => void
  onDelete: (id: string) => void
  onClose: () => void
}

/** "14/12/2026 om 09:05" in de lokale tijd; een ongeldig tijdstip toont niets. */
function stamp(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? t('opmerkingen.wanneer', { datum: formatDate(d), tijd: formatTime(d) }) : ''
}

const texts = (): CommentsPanelTexts => ({
  title: t('opmerkingen.titel'),
  close: t('opmerkingen.sluiten'),
  yourName: t('opmerkingen.jouwNaam'),
  nameHelp: t('opmerkingen.naamUitleg'),
  nameHelpShared: t('opmerkingen.naamUitlegGedeeld'),
  target: t('opmerkingen.bij'),
  newComment: t('opmerkingen.nieuw'),
  place: t('opmerkingen.plaatsen'),
  list: (n) => t('opmerkingen.lijst', { n }),
  onlyOpen: t('opmerkingen.alleenOpen'),
  none: t('opmerkingen.geen'),
  unknownAuthor: t('opmerkingen.onbekend'),
  about: (naam) => t('opmerkingen.overOnderdeel', { naam }),
  nodeGone: t('opmerkingen.onderdeelWeg'),
  unnamed: t('reading.naamloos'),
  resolved: t('opmerkingen.opgelost'),
  resolve: t('opmerkingen.oplossen'),
  reopen: t('opmerkingen.heropenen'),
  statusPlaced: t('opmerkingen.statusGeplaatst'),
  statusResolved: t('opmerkingen.statusOpgelost'),
  statusReopened: t('opmerkingen.statusHeropend'),
  statusDeleted: t('opmerkingen.statusVerwijderd'),
  delete: t('opmerkingen.verwijderen'),
  deleteGroup: t('opmerkingen.verwijderGroep'),
  deleteConfirm: t('opmerkingen.verwijderBevestig'),
  deleteYes: t('opmerkingen.verwijderJa'),
  deleteNo: t('opmerkingen.verwijderNee'),
  orphanHelp: t('opmerkingen.weesUitleg'),
  placeHelp: t('opmerkingen.uitlegPlaatsen'),
  charsLeft: (n, max) => t('opmerkingen.teken', { n, max }),
  charLimit: (max) => t('opmerkingen.tekenLimiet', { max }),
  historyTitle: t('geschiedenis.titel'),
  historyEmpty: t('geschiedenis.leeg'),
})

export function CommentsPanel({ plan, ...rest }: CommentsPanelProps) {
  const labels = nodeLabels(plan)
  const targets: [string, string][] = [
    [plan.familyMember.id, plan.familyMember.name || t('opmerkingen.persoon')],
    ...flatAspects(plan.aspects).map((a): [string, string] => [a.id, a.title || t('reading.naamloos')]),
  ]
  return <CommentsPanelView {...rest} texts={texts()} targets={targets} nodeLabel={(id) => labels.get(id)} stamp={stamp} />
}

function flatAspects(aspects: FamilyPlan['aspects']): FamilyPlan['aspects'] {
  return aspects.flatMap((a) => [a, ...flatAspects(a.subAspects ?? [])])
}

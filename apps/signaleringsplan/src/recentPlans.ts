/*
 * Recente plannen in Signaleringsplan (#178, spec §5.1, startscherm.md §4 en §5.4, B-30, ADR-0015).
 *
 * Het record is dat van startscherm.md §4.1, ongewijzigd: `id, v, app, kind, key, at`, met
 * `app: "signaleringsplan"` en `kind: "indexeddb"`, in de gedeelde database `binnenzak-recent`.
 * Waarom daar en niet in `binnenzak-signaleringsplan` (zoals de issuetekst zegt): B-30 en spec
 * §5.1 (aanvaard) kiezen die database, zodat de launcher de lijst kan lezen zonder de versleutelde
 * opslag van de app te openen. Geen titel, geen bestandsnaam, geen handle (ADR-0015): de titel
 * leest de app pas bij "Verder", uit het document zelf (session.peek).
 * In de modus `shared` doet de lijst niets: dat regelen @binnenzak/ui en @binnenzak/core.
 */
import { useRecentPlans as useUiRecentPlans, type RecentPlans } from '@binnenzak/ui'
import { APP_ID } from './format/signaleringsplan'

export type { RecentPlans }

export const useRecentPlans = (shared: boolean, indexedDB?: IDBFactory | null): RecentPlans =>
  useUiRecentPlans({ app: APP_ID, shared, ...(indexedDB === undefined ? {} : { indexedDB }) })

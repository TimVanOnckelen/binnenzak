/*
 * Meldingen: de provider, de plek en de weergave staan sinds #174 in @binnenzak/ui. Hier geeft
 * Gezinsplan alleen de tekst voor de meldingenzone mee.
 */
import type { ReactNode } from 'react'
import { NoticeProvider as UiNoticeProvider } from '@binnenzak/ui'
import { t } from '../i18n'

export { Notice, NoticeSlot } from '@binnenzak/ui'

export function NoticeProvider({ children }: { children: ReactNode }) {
  return <UiNoticeProvider regionLabel={t('notice.meldingen')}>{children}</UiNoticeProvider>
}

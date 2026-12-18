/*
 * Het technische overzicht van Signaleringsplan (#188, shell.md §2.2 en §2.5): wat de app in deze
 * browser bewaart, met doel en termijn, en de knop om alles te wissen.
 *
 * Eén tabblad. De tabs "Over" en "Privacyverklaring" komen met #191. Het kader (modale dialoog,
 * sluitknop, meldingen) komt uit @binnenzak/ui, zoals in Gezinsplan.
 *
 * De knop onderaan verschilt per modus:
 * - `shared`: "Afmelden en wissen" (ADR-0007 punt 3), dezelfde handeling als in de werkbalk;
 * - `personal`: "Alles wissen op dit toestel" (shell.md §2.5). Waarom de hele origin: er is één
 *   soort wissen voor de gebruiker, en de tekst zegt dat alle binnenzak-apps gewist worden.
 */
import { Button, InfoDialogFrame, StorageTable, type StorageRow } from '@binnenzak/ui'
import { t } from '../i18n'
import { signaleringsplanStorage, type InfoStorage, type InfoStorageEntry } from './infoStorage'

export type InfoTab = 'opslag'

export interface InfoDialogProps {
  open: boolean
  shared: boolean
  /** Na hoeveel minuten zonder activiteit `shared` wist; alleen getoond in `shared`. */
  idleMinutes: number
  onClose: () => void
  /** `shared`: afmelden en wissen. */
  onLogout: () => void
  /** `personal`: alles wissen op dit toestel. */
  onWipeAll: () => void
  storage?: InfoStorage
}

const rows = (entries: readonly InfoStorageEntry[], kind: string): StorageRow[] =>
  entries.map((e) => ({ name: e.name, kind, purpose: e.purpose, duration: e.duration, shared: e.shared }))

export function InfoDialog({ open, shared, idleMinutes, onClose, onLogout, onWipeAll, storage = signaleringsplanStorage() }: InfoDialogProps) {
  const alle = [
    ...rows(storage.databases, t('info.indexedDB')),
    ...rows(storage.localKeys, t('info.localStorage')),
    ...rows(storage.sessionKeys, t('info.sessionStorage')),
  ]
  return (
    <InfoDialogFrame<InfoTab>
      tab={open ? 'opslag' : null}
      tabs={[['opslag', t('info.tabOpslag')]]}
      tablistLabel={t('info.tabs')}
      closeLabel={t('info.sluiten')}
      onTab={() => {}}
      onClose={onClose}
      titleId="info-title"
    >
      {open && (
        <article>
          <h1 id="info-title">{t('info.titel')}</h1>
          <p>{t('info.intro')}</p>
          {shared ? <p><strong>{t('info.gedeeld', { minuten: idleMinutes })}</strong></p> : null}
          <StorageTable
            rows={alle}
            texts={{
              name: t('info.kolomNaam'),
              kind: t('info.kolomWaar'),
              purpose: t('info.kolomWat'),
              duration: t('info.kolomDuur'),
              shared: t('info.kolomGedeeld'),
              label: t('info.tabel'),
            }}
          />
          <p>{t('info.geenCookies')}</p>
          <h2>{t('info.wissenTitel')}</h2>
          <p>{shared ? t('info.wissenGedeeld') : t('info.wissenPersoonlijk')}</p>
          <Button variant="danger" onClick={shared ? onLogout : onWipeAll}>
            {shared ? t('sessie.afmelden') : t('info.allesWissen')}
          </Button>
        </article>
      )}
    </InfoDialogFrame>
  )
}

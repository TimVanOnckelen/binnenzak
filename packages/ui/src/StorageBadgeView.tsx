export type StorageBadgeState = 'ok' | 'pending' | 'error' | 'off' | 'shared'

/**
 * Weergave van de opslagstatus: waar (`place`), hoe het ervoor staat (`status`) en eventueel een
 * bestandsnaam. De teksten komen van de app (i18n). De status staat altijd in woorden; kleur is
 * alleen een extra signaal (WCAG 1.4.1). Geen live region: bij elke autosave zou ze opnieuw
 * voorgelezen worden.
 */
export function StorageBadge({
  place,
  status,
  state,
  file,
  title,
  onClick,
}: {
  place: string
  status: string
  state: StorageBadgeState
  file?: string | null
  title?: string
  onClick: () => void
}) {
  return (
    <button type="button" className="saved storage-badge" data-state={state} onClick={onClick} title={title}>
      <span className="storage-badge-place">{place}</span>
      <span aria-hidden="true"> · </span>
      <span className="storage-badge-status">{status}</span>
      {file && (
        <>
          <span aria-hidden="true"> · </span>
          <span className="storage-badge-file">{file}</span>
        </>
      )}
    </button>
  )
}

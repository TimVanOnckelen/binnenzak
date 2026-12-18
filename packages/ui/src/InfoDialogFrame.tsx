/*
 * Het kader van de infodialoog: een modale <dialog> met tabbladen, een sluitknop en een plek voor
 * de meldingen (#13, #174, verhuisd uit Gezinsplan, components/InfoDialog.tsx). De inhoud van de
 * tabbladen (over, privacy, cookies) is van de app; het pakket heeft geen eigen zinnen (B-07).
 *
 * Een modaal venster maakt de rest van de pagina inert, ook de meldingen: zolang het open is,
 * staan ze hier (WCAG 4.1.3, 2.4.3). Bij sluiten verhuizen ze terug naar de pagina.
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { NoticeSlot } from './NoticeProvider'

export interface InfoDialogFrameProps<T extends string> {
  /** Het open tabblad, of null als de dialoog dicht is. */
  tab: T | null
  tabs: readonly (readonly [T, string])[]
  tablistLabel: string
  closeLabel: string
  onTab: (tab: T) => void
  onClose: () => void
  /** De id van de titel (h1) in de inhoud, voor aria-labelledby. */
  titleId?: string
  children: ReactNode
}

export function InfoDialogFrame<T extends string>({
  tab,
  tabs,
  tablistLabel,
  closeLabel,
  onTab,
  onClose,
  titleId = 'info-title',
  children,
}: InfoDialogFrameProps<T>) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (tab && !d.open) d.showModal()
    if (!tab && d.open) d.close()
  }, [tab])

  return (
    <dialog ref={ref} className="info" onClose={onClose} aria-labelledby={titleId}>
      <div className="info-head">
        <div role="tablist" aria-label={tablistLabel}>
          {tabs.map(([key, label]) => (
            <Button variant="bare" key={key} role="tab" aria-selected={tab === key} onClick={() => onTab(key)}>
              {label}
            </Button>
          ))}
        </div>
        <Button variant="icon" aria-label={closeLabel} onClick={onClose}>
          ×
        </Button>
      </div>
      {tab && <NoticeSlot />}
      <div className="info-body">{children}</div>
    </dialog>
  )
}

export interface StorageRow {
  /** De naam van de database of sleutel; wordt als code getoond. */
  name: string
  /** Soort opslag, bv. IndexedDB of localStorage. */
  kind: string
  purpose: string
  duration: string
  /**
   * Optioneel (#188): wat er in de modus `shared` met deze rij gebeurt. Alleen getoond als
   * `texts.shared` er is, zodat een app zonder die kolom (Gezinsplan) niets merkt.
   */
  shared?: string
}

export interface StorageTableTexts {
  name: string
  kind: string
  purpose: string
  duration: string
  /** Kop van de optionele kolom "op een gedeeld toestel"; zonder deze tekst geen kolom. */
  shared?: string
  /** Naam van het scrollgebied, zodat het met het toetsenbord bereikbaar en benoemd is (WCAG 2.1.1 en 4.1.2, #189); verplicht, want het gebied is altijd focusbaar. */
  label: string
}

/**
 * De tabel van alles wat de app in de browser bewaart (cookieverklaring). De app geeft de databases
 * en sleutels als rijen mee: wat hier staat, moet overeenkomen met wat de app echt schrijft.
 */
export function StorageTable({ rows, texts }: { rows: readonly StorageRow[]; texts: StorageTableTexts }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={texts.label}>
      <table>
        <thead>
          <tr>
            <th>{texts.name}</th>
            <th>{texts.kind}</th>
            <th>{texts.purpose}</th>
            <th>{texts.duration}</th>
            {texts.shared !== undefined && <th>{texts.shared}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.kind}:${r.name}`}>
              <td>
                <code>{r.name}</code>
              </td>
              <td>{r.kind}</td>
              <td>{r.purpose}</td>
              <td>{r.duration}</td>
              {texts.shared !== undefined && <td>{r.shared ?? ''}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

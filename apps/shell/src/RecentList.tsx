/*
 * Recente documenten in de launcher (#106, shell.md §5.3, startscherm.md §6, B-30).
 *
 * Privacy (ADR-0001, B-22, B-30):
 * - De lijst toont alleen wat createRecentStore().list() geeft: app en tijdstip, nooit een titel.
 *   De shell opent de database van een app nooit (shell.md §2.1), ook niet om een titel te tonen.
 * - Een fout bij het lezen geeft een lege lijst, zonder melding en zonder log: er is niets
 *   zinvols te melden, en een browserfout kan inhoud citeren.
 * - Openen gaat via sessionStorage (`binnenzak_open`, shell.md §2.3), niet via de URL: zo komt er
 *   geen document-ID in de adresbalk, de geschiedenis of een verzoek naar de hosting.
 *
 * Gedeeld toestel (ADR-0007, B-01): in `shared` staat het blok niet in de DOM en wordt de store niet
 * eens aangemaakt, zodat er geen database `binnenzak-recent` ontstaat. De modus komt uit de
 * gedeelde bron van de pagina (policy.ts, ModeSource): de stores en de overdracht lezen hem bij elke
 * actie, zodat een escalatie naar `shared` vanuit een ander tabblad meteen elke schrijfactie stopt,
 * ook vóór React opnieuw rendert.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { createRecentStore, writeHandoff, type RecentRef, type RecentStore } from '@binnenzak/core'
import { Button } from '@binnenzak/ui'
import type { AppEntry } from './apps'
import { formatDate, formatTime, t } from './i18n'
import { safe, type ModeSource } from './policy'

export interface RecentListProps {
  /** De actuele modus van de pagina, dezelfde bron als de instellingen. */
  mode: ModeSource
  apps: readonly AppEntry[]
  /** Injecteerbaar voor tests. */
  indexedDB?: IDBFactory | null
  sessionStorage?: () => Pick<Storage, 'setItem'> | undefined
  navigate?: (url: string) => void
  /**
   * De lijst is net gewist ("Alles wissen"): leeg tonen zonder IndexedDB te openen. Waarom: openen
   * maakt de database `binnenzak-recent` meteen opnieuw aan, en dan is het toestel na het wissen
   * niet leeg (shell.md §9.4, I2).
   */
  knownEmpty?: boolean
}

export function RecentList(props: RecentListProps) {
  const mode = useSyncExternalStore(props.mode.subscribe, props.mode.get)
  // Alles behalve exact 'personal' telt als gedeeld (fail-closed).
  if (mode !== 'personal') return null
  return <RecentListPersonal {...props} />
}

interface Item {
  ref: RecentRef
  app: AppEntry
}

const newestFirst = (a: Item, b: Item) => (a.ref.at < b.ref.at ? 1 : a.ref.at > b.ref.at ? -1 : a.ref.id < b.ref.id ? 1 : -1)

/**
 * Waarom de status eerst leeg en pas daarna de tekst: een tweede "Vergeten" geeft dezelfde tekst,
 * en een live region die niet verandert, wordt niet opnieuw voorgelezen (WCAG 4.1.3). Waarom niet
 * in dezelfde tik: dan ziet de schermlezer geen tussenstap. 100 ms is kort genoeg om niet te storen
 * en lang genoeg voor NVDA, JAWS en VoiceOver om de lege toestand op te merken.
 */
const STATUS_DELAY_MS = 100

function RecentListPersonal({
  mode,
  apps,
  indexedDB,
  knownEmpty = false,
  sessionStorage = () => safe(() => window.sessionStorage),
  navigate = (url) => window.location.assign(url),
}: RecentListProps) {
  // Eén store per beschikbare app, één keer per mount. Waarom de modusbron en niet `'personal'`:
  // bij een escalatie naar `shared` (ander tabblad) moet elke volgende actie van de store niets meer
  // doen, ook als die nog loopt of komt vóór deze lijst uit de DOM is (B-01, B-30).
  const [stores] = useState(() =>
    apps
      .filter((app) => app.beschikbaar)
      .map((app) => ({
        app,
        store: createRecentStore({ app: app.id, mode: mode.get, indexedDB, log: () => {} }) as RecentStore,
      })),
  )
  useEffect(() => () => stores.forEach((s) => s.store.close()), [stores])

  const [items, setItems] = useState<Item[] | null>(knownEmpty ? [] : null)
  const [status, setStatus] = useState('')
  const statusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(statusTimer.current), [])
  const headingRef = useRef<HTMLHeadingElement>(null)

  const load = useCallback(async () => {
    const lists = await Promise.all(
      stores.map(async ({ app, store }) => {
        try {
          return (await store.list()).map((ref) => ({ ref, app }))
        } catch {
          return []
        }
      }),
    )
    return lists.flat().sort(newestFirst)
  }, [stores])

  useEffect(() => {
    if (knownEmpty) return
    let cancelled = false
    void load().then((list) => {
      if (!cancelled) setItems(list)
    })
    return () => {
      cancelled = true
    }
  }, [load, knownEmpty])

  const storeFor = (app: AppEntry) => stores.find((s) => s.app.id === app.id)?.store

  const announce = (text: string) => {
    clearTimeout(statusTimer.current)
    setStatus('')
    statusTimer.current = setTimeout(() => setStatus(text), STATUS_DELAY_MS)
  }

  const afterChange = async (ok: boolean, okText: string) => {
    setItems(await load())
    announce(ok ? okText : t('shell.recent.mislukt'))
    // De knop die de gebruiker koos, verdwijnt: de focus gaat naar de kop van het blok (WCAG 2.4.3).
    headingRef.current?.focus()
  }

  const forget = async (item: Item) => {
    let ok = true
    try {
      await storeFor(item.app)?.remove(item.ref.id)
    } catch {
      ok = false
    }
    await afterChange(ok, t('shell.recent.vergetenGelukt'))
  }

  const clearAll = async () => {
    const results = await Promise.allSettled(stores.map((s) => s.store.clear()))
    await afterChange(
      results.every((r) => r.status === 'fulfilled'),
      t('shell.recent.wissenGelukt'),
    )
  }

  const open = (e: MouseEvent<HTMLAnchorElement>, item: Item) => {
    // Met een modifier-toets of een andere muisknop kiest de gebruiker zelf (bv. een nieuw
    // tabblad): dan geen overdracht, de app opent dan gewoon haar startscherm.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    // De actuele modus: in `shared` schrijft writeHandoff niets (shell.md §2.3).
    writeHandoff(safe(sessionStorage), { app: item.app.id, key: item.ref.key }, mode.get())
    // Ook als de overdracht niet lukte: de app opent dan haar startscherm, de gebruiker verliest niets.
    navigate(item.app.pad)
  }

  const params = (item: Item) => {
    const at = new Date(item.ref.at)
    return { app: t(item.app.naamKey), datum: formatDate(at), tijd: formatTime(at) }
  }

  return (
    <section className="recent" aria-labelledby="recent-kop">
      <h2 id="recent-kop" ref={headingRef} tabIndex={-1}>
        {t('shell.recent.titel')}
      </h2>
      <p className="hint">{t('shell.recent.uitleg')}</p>
      {items !== null && items.length === 0 && <p className="recent-leeg">{t('shell.recent.leeg')}</p>}
      {items !== null && items.length > 0 && (
        <>
          {/* role=list: Safari leest een lijst met list-style: none anders niet als lijst voor. */}
          <ul className="recent-list" role="list">
            {items.map((item) => (
              <li key={item.ref.id} className="recent-item">
                <a href={item.app.pad} onClick={(e) => open(e, item)}>
                  {t('shell.recent.item', params(item))}
                </a>
                <Button variant="link" aria-label={t('shell.recent.vergetenLabel', params(item))} onClick={() => void forget(item)}>
                  {t('shell.recent.vergeten')}
                </Button>
              </li>
            ))}
          </ul>
          <Button onClick={() => void clearAll()}>{t('shell.recent.wissen')}</Button>
        </>
      )}
      {/* Live region die al in de DOM staat, zodat een schermlezer de wijziging voorleest (WCAG 4.1.3). */}
      <p className="sr-only" role="status">
        {status}
      </p>
    </section>
  )
}

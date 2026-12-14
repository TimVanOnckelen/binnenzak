import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FiCornerUpLeft, FiCornerUpRight, FiMaximize2, FiMinimize2 } from 'react-icons/fi'
import './app.css'
import type { FamilyPlan, PageOrientation, PageSize } from './types'
import { usePlanStore } from './usePlanStore'
import { CRYPTO_ERROR_CODES, FILE_EXTENSION, isCryptoError, type CryptoErrorCode } from '@binnenzak/core'
import { emptyPlan, examplePlan, findAspect, pageSizeMm, shrinkPlanImages, stepsFor, stripHtml } from './model'
import {
  CRYPTO_ERROR_TEXT,
  FORMAT_ERROR_TEXT,
  encryptPlanText,
  errorCode,
  needsPassphrase,
  openEncryptedText,
  openText,
  type OpenedPlan,
} from './format/gezinsplan'
import { PassphraseDialog, type PassphraseRequest } from './components/PassphraseDialog'
import { PasskeySettings, type PasskeyActions } from './components/PasskeySettings'
import { UnlockScreen } from './components/UnlockScreen'
import {
  canUsePasskey,
  confirmPasskey,
  forgetEverything,
  getKeyring,
  isLocked,
  passkeyIsOn,
  registerForUnlock,
  turnOffPasskey,
  turnOnPasskey,
  unlock,
} from './keyring'
import { OLD_KEY_REASON, errorName } from './format/storageMigration'
import { PlanContext, type PlanContextValue } from './components/PlanContext'
import { PlanPreview, type PlanPreviewHandle } from './components/PlanPreview'
import { OverviewView, StepView, Stepper } from './components/Views'
import { Menu } from './components/Menu'
import { InfoDialog, type InfoTab } from './components/InfoDialog'
import { NoticeProvider } from './components/Notice'
import { StorageBadge } from './components/StorageBadge'
import { SharedDeviceBadge } from './components/SharedDeviceBadge'
import { IdleWarning } from './components/IdleWarning'
import { SessionEnded } from './components/SessionEnded'
import {
  endSharedSession,
  useDeviceSession,
  useDeviceStores,
  useIdleWipe,
  useSessionEndedBroadcast,
  useSharedLifecycle,
  type SessionEndReason,
} from './deviceMode'
import { useNotice } from './components/useNotice'
import { jsonBytes, planSizeLevel, type PlanSizeLevel } from './planSize'
import { applyPageRule } from './pageRule'
import {
  activeLink,
  canLinkOpenedFile,
  createGezinsplanFileConnector,
  openFileErrorText,
  saveFileErrorNotice,
  type FileLink,
} from './fileStorage'
import {
  TEXT_RECOVERED,
  TEXT_RECOVERED_DELETE,
  TEXT_RECOVERED_DELETE_CONFIRM,
  TEXT_RECOVERED_DELETE_FAILED,
  TEXT_RECOVERED_OLD,
  TEXT_RECOVERED_SAVE,
  TEXT_RECOVERED_SAVED,
  TEXT_ENCRYPTED_SAVED,
  TEXT_ENCRYPTED_SAVED_DOWNLOADS,
  TEXT_EXPORT_ENCRYPTED,
  TEXT_PASSPHRASE_SAVE_PLAIN_CONFIRM,
  TEXT_PASSKEY_DISABLED_NOTICE,
  TEXT_PASSKEY_ENABLED_NOTICE,
  TEXT_PASSKEY_MENU,
  TEXT_SAVE_AS_NEW,
  TEXT_SAVE_FILE_FAILED,
  TEXT_SESSION_ENDING,
  TEXT_SHARED_LEGAL_NOTE,
  TEXT_SHARED_LOGOUT,
  TEXT_SHARED_LOGOUT_CONFIRM,
  TEXT_SHARED_LOGOUT_CONFIRM_UNSAVED,
  TEXT_SHARED_WIPE_INCOMPLETE,
  textRecoveredMore,
} from './components/texts'

type Mode = 'overview' | 'steps'

const hasContent = (p: FamilyPlan) =>
  !!p.familyMember.name.trim() || p.aspects.some((a) => a.title || a.details.some((d) => stripHtml(d.content)))

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

// Teksten als constanten, zodat ze later makkelijk naar i18n verhuizen.
const TEXT_READ_ONLY = FORMAT_ERROR_TEXT['nieuwere-payload']
const TEXT_STORAGE_BLOCKED =
  'Op dit toestel staat een plan van een nieuwere versie van Gezinsplan. Automatisch bewaren staat uit, zodat dat plan niet overschreven wordt. Werk de app bij, of bewaar je werk als bestand.'
const TEXT_STORAGE_BLOCKED_ENCRYPTED =
  'Op dit toestel staat een plan als versleuteld bestand. Automatisch bewaren staat uit, zodat het niet overschreven wordt. Bewaar je werk als bestand.'
const TEXT_STORAGE_BLOCKED_BROKEN =
  'Je bewaarde plan kon niet geopend worden, en we konden er geen kopie van maken. Automatisch bewaren staat uit, zodat het niet overschreven wordt. Bewaar je werk als bestand.'
const TEXT_CONFLICT =
  'Dit plan is in een ander tabblad gewijzigd. Automatisch bewaren staat uit, zodat dat werk niet overschreven wordt. Herlaad de pagina om verder te werken.'
const TEXT_STORAGE_UNAVAILABLE =
  'Automatisch bewaren op dit toestel lukt niet in deze browser (bijvoorbeeld in een privévenster). Bewaar het plan als bestand (Bestand > Bewaren als bestand) om niets te verliezen.'
const TEXT_START_OVER = 'Opnieuw beginnen'
const TEXT_START_OVER_CONFIRM =
  'Opnieuw beginnen? Het plan en de kopieën op dit toestel worden gewist, omdat ze niet meer geopend kunnen worden. Heb je een bestand van je plan, dan kun je dat daarna openen.'
const TEXT_WIPE_FAILED = 'Wissen is niet helemaal gelukt. Probeer het opnieuw, of wis de sitegegevens via de instellingen van je browser.'
const TEXT_EXPORT_FAILED = 'Exporteren is mislukt.'
const TEXT_SAVE_FAILED =
  'Automatisch bewaren op dit toestel is mislukt, waarschijnlijk omdat het plan te groot is. Bewaar het plan als bestand (Bestand > Bewaren als bestand) om niets te verliezen.'
const TEXT_SIZE: Record<Exclude<PlanSizeLevel, 'ok'>, string> = {
  warn: 'Dit plan is groter dan 5 MB, vooral door afbeeldingen. Bewaar het als bestand en gebruik waar het kan kleinere afbeeldingen.',
  over: 'Dit plan is groter dan 10 MB. Er kunnen geen afbeeldingen meer bij. Verwijder eerst enkele afbeeldingen.',
}
const textImagesRemoved = (n: number) =>
  n === 1
    ? '1 afbeelding van een externe website werd verwijderd. Voeg ze opnieuw toe als bestand.'
    : `${n} afbeeldingen van een externe website werden verwijderd. Voeg ze opnieuw toe als bestand.`

function App() {
  const { policy, sessionEnded, endReason, startWipe } = useDeviceSession()
  const [ending, setEnding] = useState(false)
  // Modus "gedeeld toestel" (#13): afmelden of inactiviteit. Het plan verdwijnt meteen van het
  // scherm (PlanApp wordt afgebroken), daarna wist endSharedSession alles en herlaadt de pagina.
  // Bij afmelden verwittigt endSharedSession ook de andere tabbladen (ADR-0007 §3).
  const endSession = useCallback((reason: SessionEndReason) => {
    setEnding(true)
    void endSharedSession({ reason })
  }, [])
  // Een ander tabblad meldde af: dit tabblad wist zichzelf, zonder te vragen. Waarom zonder
  // bevestiging: afmelden betekent dat de volgende gebruiker niets meer mag zien, ook niet hier.
  // Waarom `announce: false`: het bericht is al bij alle tabbladen; opnieuw uitzenden kaatst rond.
  const endFromOtherTab = useCallback(() => {
    setEnding(true)
    void endSharedSession({ reason: 'afgemeld', announce: false })
  }, [])
  useSessionEndedBroadcast(policy.mode === 'shared' && !sessionEnded && !ending, endFromOtherTab)
  if (policy.mode === 'shared' && sessionEnded)
    return <SessionEnded reason={endReason ?? 'afgemeld'} wipeIncomplete={startWipe?.ok === false} />
  if (ending) return <p className="loading" role="status">{TEXT_SESSION_ENDING}</p>
  const app = <PlanApp onEndSession={endSession} />
  return <NoticeProvider>{policy.mode === 'shared' ? app : <KeyGate>{app}</KeyGate>}</NoticeProvider>
}

/**
 * #12 (versleuteling.md §3.3, toestand `vergrendeld`): staat er een passkey op dit toestel, dan
 * eerst ontgrendelen, en pas daarna de app (die records leest en bewaart). Niet in de modus
 * `shared`: daar is er geen sleutelopslag (#13).
 */
function KeyGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'bezig' | 'vergrendeld' | 'open'>('bezig')
  useEffect(() => {
    let cancelled = false
    isLocked(getKeyring()).then((locked) => {
      if (!cancelled) setState(locked ? 'vergrendeld' : 'open')
    })
    return () => {
      cancelled = true
    }
  }, [])
  if (state === 'bezig') return <p className="loading" role="status">Plan laden…</p>
  if (state === 'vergrendeld') {
    return (
      <UnlockScreen
        onUnlock={async () => {
          await unlock(getKeyring())
          setState('open')
        }}
        onStartOver={() => forgetEverything(getKeyring())}
      />
    )
  }
  return children
}

function PlanApp({ onEndSession }: { onEndSession: (reason: SessionEndReason) => void }) {
  const notice = useNotice()
  const device = useDeviceSession()
  const shared = device.policy.mode === 'shared'
  const stores = useDeviceStores()
  const store = usePlanStore(stores.store, stores.storage)
  const { plan, update, replace, undo, redo, loadRemovedImages, saveError, readOnly, autosaveBlocked, autosaveConflict, storageUnavailable } = store
  const loading = store.status === 'loading'
  const { notify: showNotice, dismiss: hideNotice, close: closeNotice } = notice

  // Stable getter on the latest plan: editors capture it once (see PlanContext.planBytes).
  const planRef = useRef(plan)
  useEffect(() => {
    planRef.current = plan
  }, [plan])
  const getPlanBytes = useCallback(() => jsonBytes(planRef.current), [])

  // Size warnings (ADR-0003 punt 6), only when the level changes, so a closed notice stays closed.
  const sizeLevel = planSizeLevel(store.planBytes)
  useEffect(() => {
    if (sizeLevel === 'ok') hideNotice('plan-size')
    else showNotice({ id: 'plan-size', tone: sizeLevel === 'over' ? 'error' : 'warning', text: TEXT_SIZE[sizeLevel] })
  }, [sizeLevel, showNotice, hideNotice])

  // A failed autosave must not go unnoticed: the user would think the plan is kept.
  // #12: kon de versleutelde opslag niet starten, dan de melding van die code (versleuteling.md §6).
  // Bij `sleutel-kwijt` biedt de melding "Opnieuw beginnen" aan, na bevestiging.
  const cryptoCode = (CRYPTO_ERROR_CODES as readonly string[]).includes(storageUnavailable ?? '')
    ? (storageUnavailable as CryptoErrorCode)
    : null
  const { wipe: wipeStore } = store
  const startOver = useCallback(() => {
    if (!window.confirm(TEXT_START_OVER_CONFIRM)) return
    wipeStore().then(
      () => window.location.reload(),
      (error: unknown) => {
        console.error('Wissen mislukt:', errorName(error))
        showNotice({ id: 'wipe', tone: 'error', text: TEXT_WIPE_FAILED, focus: true })
      },
    )
  }, [wipeStore, showNotice])
  useEffect(() => {
    if (saveError) {
      showNotice({
        id: 'autosave',
        tone: 'error',
        text: cryptoCode ? CRYPTO_ERROR_TEXT[cryptoCode] : storageUnavailable ? TEXT_STORAGE_UNAVAILABLE : TEXT_SAVE_FAILED,
        action: cryptoCode === 'sleutel-kwijt' ? { label: TEXT_START_OVER, onSelect: startOver } : undefined,
      })
    } else hideNotice('autosave')
  }, [saveError, storageUnavailable, cryptoCode, startOver, showNotice, hideNotice])

  // Autosave staat uit omdat het bewaarde plan niet overschreven mag worden (spec §4, #11).
  useEffect(() => {
    if (autosaveBlocked) {
      const text =
        autosaveBlocked === 'ongeldig'
          ? TEXT_STORAGE_BLOCKED_BROKEN
          : autosaveBlocked === 'versleuteld'
            ? TEXT_STORAGE_BLOCKED_ENCRYPTED
            : TEXT_STORAGE_BLOCKED
      showNotice({ id: 'autosave-blocked', tone: 'warning', text })
    } else hideNotice('autosave-blocked')
  }, [autosaveBlocked, showNotice, hideNotice])

  // Een ander tabblad bewaarde dit plan: niet stil verder overschrijven (#11, ADR-0006).
  useEffect(() => {
    if (autosaveConflict) showNotice({ id: 'autosave-conflict', tone: 'error', text: TEXT_CONFLICT })
    else hideNotice('autosave-conflict')
  }, [autosaveConflict, showNotice, hideNotice])

  // Images that were dropped from the autosave (#4): say so once instead of losing them silently.
  useEffect(() => {
    if (loadRemovedImages > 0) showNotice({ id: 'images-removed', tone: 'warning', text: textImagesRemoved(loadRemovedImages) })
  }, [loadRemovedImages, showNotice])
  const [mode, setMode] = useState<Mode>('overview')
  const [step, setStep] = useState(0)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [info, setInfo] = useState<InfoTab | null>(null)
  const [bigPreview, setBigPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  // In de modus `shared` leven de pagina-instellingen alleen in deze state (pageStorage bewaart niets).
  const { pageStorage } = stores
  const [pageSize, setPageSize] = useState<PageSize>(() => (pageStorage.getItem('gezinsplan_page_size') === 'A3' ? 'A3' : 'A4'))
  const [orientation, setOrientation] = useState<PageOrientation>(() =>
    pageStorage.getItem('gezinsplan_page_orientation') === 'portrait' ? 'portrait' : 'landscape',
  )
  // Eén bestandsconnector per tabblad: de handles van geopende bestanden leven alleen hier.
  const [files] = useState(createGezinsplanFileConnector)
  const [fileLink, setFileLink] = useState<FileLink | null>(null)
  const linkedFile = activeLink(fileLink, store.documentId, files)
  // Versleutelen met een zin (#12, versleuteling.md §4). `store.fromEncryptedFile`: het document
  // kwam uit een versleuteld bestand. Dan stelt "Bewaren als bestand" opnieuw de versleutelde
  // export voor, zodat er nooit stil een klare kopie ontstaat (§4.1). Waarom in de store en niet
  // in React-state: die vlag moet een herlaadbeurt, een nieuw tabblad en een herstart overleven,
  // zolang het plan zelf in de lokale opslag staat.
  const [passphrase, setPassphrase] = useState<{ request: PassphraseRequest; fileText?: string } | null>(null)
  const encryptingPlan = useRef<FamilyPlan | null>(null)
  // Laag 2 (#12): de instellingen voor de passkey. Alleen in de persoonlijke modus.
  const [passkeyOpen, setPasskeyOpen] = useState(false)
  const passkeyActions = useMemo<PasskeyActions>(() => {
    const k = () => getKeyring()
    return {
      isOn: () => passkeyIsOn(k()),
      canUse: () => canUsePasskey(k()),
      register: () => registerForUnlock(k()),
      confirm: (reg) => confirmPasskey(k(), reg),
      turnOn: (reg) => turnOnPasskey(k(), reg),
      turnOff: () => turnOffPasskey(k()),
    }
  }, [])
  const previewRef = useRef<PlanPreviewHandle>(null)
  const [printSrc, setPrintSrc] = useState<string | null>(null)

  const setPage = (size: PageSize, o: PageOrientation) => {
    setPageSize(size)
    setOrientation(o)
    try {
      pageStorage.setItem('gezinsplan_page_size', size)
      pageStorage.setItem('gezinsplan_page_orientation', o)
    } catch {
      // Een instelling die niet bewaard kan worden, is geen reden om het formaat niet te wijzigen.
    }
  }

  // Modus "gedeeld toestel" (#13): restanten die bij de start niet gewist konden worden.
  const startWipeFailed = device.startWipe?.ok === false
  useEffect(() => {
    if (startWipeFailed) showNotice({ id: 'start-wipe', tone: 'error', text: TEXT_SHARED_WIPE_INCOMPLETE })
  }, [startWipeFailed, showNotice])

  // Welk plan het laatst als bestand bewaard werd. Waarom: in de modus `shared` gaat al de rest
  // verloren bij afmelden, inactiviteit of sluiten, dus daar waarschuwen we voor.
  const [fileSavedPlan, setFileSavedPlan] = useState<FamilyPlan | null>(null)
  const unsavedWork = hasContent(store.documentPlan) && store.documentPlan !== fileSavedPlan
  const leaving = useRef(false)
  useSharedLifecycle(shared, unsavedWork, leaving)
  const endSession = useCallback(
    (reason: SessionEndReason) => {
      leaving.current = true
      onEndSession(reason)
    },
    [onEndSession],
  )
  // Inactiviteit wist alleen dit tabblad: elk tabblad heeft zijn eigen timer. Waarom niet alle
  // tabbladen: in een ander tabblad kan iemand net aan het werk zijn, en dat werk zou zonder
  // waarschuwing verdwijnen. Dat tabblad wist zich na zijn eigen inactiviteit.
  const endIdle = useCallback(() => endSession('tabblad'), [endSession])
  const idle = useIdleWipe(shared, device.policy.idleTimeoutMs, endIdle)
  const logout = () => {
    if (!window.confirm(unsavedWork ? TEXT_SHARED_LOGOUT_CONFIRM_UNSAVED : TEXT_SHARED_LOGOUT_CONFIRM)) return
    endSession('afgemeld')
  }

  const notify = useCallback((message: string) => setToast(message), [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])

  // Kopieën in de back-ups van IndexedDB (opvolgpunt #10/PR #72): een bewaard plan dat niet te
  // openen was, of een restant van een oudere versie. Eén melding per kopie, de oudste eerst, bij
  // elke start opnieuw tot de gebruiker ze verwijdert. Waarom niet stil laten staan: het zijn
  // kopieën van persoonsgegevens, op een toestel dat soms gedeeld wordt (ADR-0001, ADR-0007).
  const recoveredCopy = store.recovered[0]
  const recoveredMore = store.recovered.length - 1
  const { deleteRecovered } = store
  // Welke kopie al als bestand bewaard werd: de melding zegt dat dan, en vraagt om te verwijderen.
  const [savedCopy, setSavedCopy] = useState<typeof recoveredCopy | null>(null)
  const shownRecovered = useRef<string | null>(null)
  useEffect(() => {
    const id = recoveredCopy ? `recovered-${recoveredCopy.id ?? 'sessie'}` : null
    // Een vorige melding die niet meer klopt (bv. na wissen): weghalen. Na een actie van de
    // gebruiker deed `closeNotice` dat al, met focusherstel.
    if (shownRecovered.current && shownRecovered.current !== id) hideNotice(shownRecovered.current)
    shownRecovered.current = id
    if (!recoveredCopy || !id) return
    const saved = savedCopy === recoveredCopy
    const base = saved ? TEXT_RECOVERED_SAVED : recoveredCopy.reason === OLD_KEY_REASON ? TEXT_RECOVERED_OLD : TEXT_RECOVERED
    showNotice({
      id,
      tone: 'warning',
      text: recoveredMore > 0 ? base + textRecoveredMore(recoveredMore) : base,
      action: {
        label: TEXT_RECOVERED_SAVE,
        onSelect: () => {
          files.save(recoveredCopy.text, { name: `gezinsplan-kopie${FILE_EXTENSION}` }).then(() => {
            // De melding blijft staan (met de focus op dezelfde knop) en zegt dat het gelukt is;
            // de kopie op dit toestel verdwijnt pas als de gebruiker dat zelf kiest.
            hideNotice('save-file')
            setSavedCopy(recoveredCopy)
          }, (error: unknown) => {
            if (!saveFileErrorNotice(error)) return
            console.error('Kopie bewaren mislukt:', errorName(error))
            showNotice({ id: 'save-file', tone: 'error', text: TEXT_SAVE_FILE_FAILED, focus: true })
          })
        },
      },
      // Zonder id (back-ups niet leesbaar) kunnen we ze niet gericht verwijderen; dan blijft
      // alleen 'Gegevens van dit toestel wissen'.
      actions: recoveredCopy.id === undefined ? [] : [{
        label: TEXT_RECOVERED_DELETE,
        onSelect: () => {
          if (!window.confirm(TEXT_RECOVERED_DELETE_CONFIRM)) return
          // Vooraf loslaten: zo haalt de effect deze melding niet weg via hideNotice (zonder
          // focusherstel) als ze vóór de `then` hieronder opnieuw loopt.
          shownRecovered.current = null
          deleteRecovered(recoveredCopy).then(() => {
            // Via close, niet via hideNotice: de knop met de focus verdwijnt, en de focus mag
            // niet op <body> vallen (WCAG 2.4.3).
            closeNotice(id)
            hideNotice('recovered-delete')
            notify('De kopie is van dit toestel gewist')
          }, (error: unknown) => {
            shownRecovered.current = id
            console.error('Kopie verwijderen mislukt:', errorName(error))
            showNotice({ id: 'recovered-delete', tone: 'error', text: TEXT_RECOVERED_DELETE_FAILED, focus: true })
          })
        },
      }],
    })
  }, [recoveredCopy, recoveredMore, savedCopy, files, deleteRecovered, showNotice, hideNotice, closeNotice, notify])

  const ctx: PlanContextValue = useMemo(
    () => ({ plan, update, focusId, setFocusId, notify, planBytes: getPlanBytes }),
    [plan, update, focusId, notify, getPlanBytes],
  )

  const steps = stepsFor(plan)
  const currentStep = Math.min(step, steps.length - 1)
  const activeStep = steps[currentStep]

  // Undo/redo outside text fields (inside them the editor's own undo applies).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTyping(e.target)) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  // Kijkt naar het eigen plan, ook als er een alleen-lezenplan getoond wordt: dat eigen plan wordt vervangen.
  const confirmDiscard = (what: string) =>
    !hasContent(store.documentPlan) || window.confirm(`${what}\n\nHet huidige plan wordt vervangen. Bewaar het eerst als bestand als je het wilt houden. (Ongedaan maken kan met Ctrl+Z.)`)

  const newPlan = () => {
    if (!confirmDiscard('Een nieuw, leeg plan starten?')) return
    replace(emptyPlan())
    setStep(0)
    setMode('overview')
  }

  const loadExample = () => {
    if (!confirmDiscard('Het voorbeeldplan laden?')) return
    replace(examplePlan())
  }

  const fileName = (ext: string) =>
    `${(plan.familyMember.name || 'plan').trim().replace(/[^\p{L}\p{N}_-]+/gu, '-')}-gezinsplan.${ext}`

  const showFileSaveError = (error: unknown) => {
    const shown = saveFileErrorNotice(error)
    // Annuleren is geen fout; anders alleen de naam loggen, nooit een bestandsnaam (ADR-0001).
    if (!shown) return
    console.error('Bewaren als bestand mislukt:', errorName(error))
    notice.notify({
      id: 'save-file',
      tone: 'error',
      text: shown.text,
      focus: true,
      action: shown.offerSaveAsNew ? { label: TEXT_SAVE_AS_NEW, onSelect: () => saveFile(true) } : undefined,
    })
  }

  // Bewaren als .binnenzak (ADR-0003, B-20) via de bestandsconnector (#11). Alleen-lezen bewaart
  // niet: dat zou een nieuwer bestand naar een oudere versie terugschrijven (spec §4).
  // Waarom geen await vóór `files.save`: de bestandskiezer en de schrijftoestemming vragen een
  // gebruikersgebaar (de klik). Serialiseren gebeurt daarom synchroon.
  const saveFile = (asNew = false, plainChosen = false) => {
    if (readOnly || loading) return
    if (!plainChosen && store.fromEncryptedFile) {
      setPassphrase({ request: { mode: 'export', reopened: true } })
      return
    }
    let text: string
    try {
      // Saniteert opnieuw: het bestand verlaat de app (#4, #51).
      text = store.fileText()
    } catch (error) {
      console.error('Bewaren als bestand mislukt:', errorCode(error))
      notice.notify({ id: 'save-file', tone: 'error', text: TEXT_SAVE_FILE_FAILED, focus: true })
      return
    }
    const docId = store.documentId
    const savedPlan = store.documentPlan
    const target = asNew ? null : linkedFile
    // Met een gekoppeld bestand (Chrome, Edge): terugschrijven met ifMatch, zodat een wijziging
    // van elders niet stil overschreven wordt. Anders de kiezer, of een download (Safari, iOS).
    const saving = target
      ? files.save(text, { ref: target, ifMatch: target.etag })
      : files.save(text, { name: fileName(FILE_EXTENSION.slice(1)) })
    saving.then(
      (ref) => {
        hideNotice('save-file')
        setFileSavedPlan(savedPlan)
        if (files.hasHandle(ref)) {
          setFileLink({ ref, docId })
          notify('Bewaard als bestand')
        } else {
          notify('Bewaard als bestand in je downloads')
        }
      },
      showFileSaveError,
    )
  }

  /** "Exporteren als versleuteld bestand": de dialoog vraagt de zin (versleuteling.md §4.1). */
  const exportEncrypted = () => {
    if (readOnly || loading) return
    setPassphrase({ request: { mode: 'export' } })
  }

  // Waarom geen "Bewaar als nieuw bestand" na een fout hier: die knop bewaart onversleuteld.
  const showEncryptedSaveError = (error: unknown) => {
    const shown = saveFileErrorNotice(error)
    if (!shown) return
    console.error('Versleuteld bewaren mislukt:', errorName(error))
    notice.notify({ id: 'save-file', tone: 'error', text: shown.text, focus: true })
  }

  const encryptForExport = async (zin: string): Promise<string> => {
    // Dezelfde gesaniteerde tekst als "Bewaren als bestand" (#4, #51), daarna versleuteld.
    encryptingPlan.current = store.documentPlan
    return encryptPlanText(store.fileText(), zin)
  }

  // Binnen de klik op "Bestand bewaren": geen await vóór files.save (gebruikersgebaar).
  // Een neutrale bestandsnaam: de naam van het kind zou anders leesbaar naast de ciphertext
  // staan (versleuteling.md §1.2 punt 7, bestandsnamen blijven zichtbaar).
  // Nooit gekoppeld (setFileLink): een latere "Bewaren als bestand" zou het anders als klare
  // tekst overschrijven.
  const saveEncrypted = (text: string) => {
    const savedPlan = encryptingPlan.current
    encryptingPlan.current = null
    files.save(text, { name: `gezinsplan-versleuteld${FILE_EXTENSION}` }).then((ref) => {
      hideNotice('save-file')
      if (savedPlan) setFileSavedPlan(savedPlan)
      notify(files.hasHandle(ref) ? TEXT_ENCRYPTED_SAVED : TEXT_ENCRYPTED_SAVED_DOWNLOADS)
    }, showEncryptedSaveError)
  }

  const savePlainAfterEncrypted = () => {
    if (!window.confirm(TEXT_PASSPHRASE_SAVE_PLAIN_CONFIRM)) return
    setPassphrase(null)
    saveFile(true, true)
  }

  const openWithPassphrase = async (zin: string) => {
    const text = passphrase?.fileText
    if (text === undefined) return
    const opened = await openEncryptedText(text, zin)
    await openOpened(opened, true)
    setFileLink(null)
  }

  const passphraseFailed = (error: unknown) => {
    const opening = passphrase?.request.mode === 'open'
    setPassphrase(null)
    console.error(opening ? 'Openen mislukt:' : 'Versleutelen mislukt:', errorName(error))
    const text = isCryptoError(error) ? CRYPTO_ERROR_TEXT[error.code] : opening ? openFileErrorText(error) : TEXT_SAVE_FILE_FAILED
    if (text) notice.notify({ id: opening ? 'open' : 'save-file', tone: 'error', text, focus: true })
  }

  const showOpenError = (error: unknown) => {
    const text = openFileErrorText(error)
    if (!text) return
    // Alleen de code of naam loggen: nooit iets uit het bestand (ADR-0001, spec §7).
    console.error('Openen mislukt:', errorName(error))
    notice.notify({ id: 'open', tone: 'error', text, focus: true })
  }

  const editorPaneRef = useRef<HTMLElement>(null)
  // Terug naar het eigen plan: de melding klopt dan niet meer, en de focus mag niet op <body> vallen (WCAG 2.4.3, 4.1.3).
  const closeReadOnly = () => {
    store.closeReadOnly()
    hideNotice('read-only')
    requestAnimationFrame(() => editorPaneRef.current?.focus())
  }

  const openOpened = async (opened: OpenedPlan, fromEncryptedFile = false) => {
    if (opened.readOnly) {
      store.openReadOnly(opened.plan)
      notice.notify({ id: 'read-only', tone: 'warning', text: TEXT_READ_ONLY, focus: true })
    } else {
      setBusy(true)
      try {
        // Afbeeldingen uit een bestand van elders verkleinen tot 1600 px (ADR-0003 punt 6).
        // Faalt nooit: een afbeelding die niet verkleind kan worden, blijft zoals ze is.
        replace(await shrinkPlanImages(opened.plan), opened.meta, { fromEncryptedFile })
      } catch (error) {
        // Verkleinen mislukt (bv. DOMParser of structuredClone): laad het al gesanitiseerde plan ongewijzigd.
        console.error('Verkleinen mislukt:', error instanceof Error ? error.name : 'onbekende fout')
        replace(opened.plan, opened.meta, { fromEncryptedFile })
      } finally {
        setBusy(false)
      }
    }
    setStep(0)
    if (opened.removedImages > 0) {
      notice.notify({ id: 'images-removed', tone: 'warning', text: textImagesRemoved(opened.removedImages) })
    }
  }

  const openFile = () => {
    if (!confirmDiscard('Een plan openen?')) return
    // Groottecontrole en UTF-8 gebeuren in de connector, vóór het inlezen (spec §6 en §7).
    files.open().then(
      async ({ ref, text }) => {
        let opened: OpenedPlan
        try {
          opened = openText(text)
        } catch (error) {
          // Versleuteld: eerst de zin vragen (versleuteling.md §5.5). De tekst blijft alleen in
          // de state van de dialoog tot die sluit.
          if (needsPassphrase(error)) return setPassphrase({ request: { mode: 'open' }, fileText: text })
          return showOpenError(error)
        }
        await openOpened(opened)
        // Het geopende bestand onthouden, zodat "Bewaren als bestand" ernaar terugschrijft.
        setFileLink(files.hasHandle(ref) && canLinkOpenedFile(text, opened) ? { ref, docId: opened.plan.id } : null)
      },
      showOpenError,
    )
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (error) {
      console.error('Exporteren mislukt:', error instanceof Error ? error.name : 'onbekende fout')
      notice.notify({ id: 'export', tone: 'error', text: TEXT_EXPORT_FAILED, focus: true })
    } finally {
      setBusy(false)
    }
  }
  const exportPng = () => run(async () => previewRef.current?.exportPng())
  const exportSvg = () => run(async () => previewRef.current?.exportSvg())

  // Printing uses a print-resolution image of the sheet so paper matches the preview exactly.
  const print = () =>
    run(async () => {
      const src = await previewRef.current?.renderPng()
      if (src) setPrintSrc(src)
    })
  useEffect(() => {
    if (!printSrc) return
    // Via CSSOM instead of a <style> element: the CSP blocks inline styles (#2, src/pageRule.ts).
    const removePageRule = applyPageRule(pageSize, orientation)
    const after = () => setPrintSrc(null)
    window.addEventListener('afterprint', after, { once: true })
    const t = setTimeout(() => window.print(), 50)
    return () => {
      clearTimeout(t)
      window.removeEventListener('afterprint', after)
      removePageRule()
    }
  }, [printSrc, pageSize, orientation])

  const wipe = async () => {
    if (!window.confirm('Alles wat Gezinsplan op dit toestel bewaart wissen? Bewaar het plan eerst als bestand als je het nog nodig hebt. Dit kan niet ongedaan gemaakt worden.')) return
    setPageSize('A4')
    setOrientation('landscape')
    setStep(0)
    setMode('overview')
    setInfo(null)
    try {
      // Wist ook de pagina-instellingen uit localStorage.
      await store.wipe()
      notify('Alle gegevens op dit toestel zijn gewist')
    } catch (error) {
      console.error('Wissen mislukt:', errorName(error))
      notice.notify({ id: 'wipe', tone: 'error', text: TEXT_WIPE_FAILED, focus: true })
    }
  }

  const selectFromPreview = (aspectId: string) => {
    const found = findAspect(plan, aspectId)
    const top = found?.parent ?? found?.aspect
    if (!top) return
    if (mode === 'steps') {
      setStep(steps.findIndex((s) => s.kind === 'domain' && s.id === top.id))
      setBigPreview(false)
    } else {
      setBigPreview(false)
      requestAnimationFrame(() => {
        const el = document.getElementById(`domain-${aspectId}`)
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        el?.classList.add('flash')
        setTimeout(() => el?.classList.remove('flash'), 1200)
      })
    }
  }

  const page = pageSizeMm(pageSize, orientation)

  return (
    <PlanContext.Provider value={ctx}>
      <div className="app">
        <header className="topbar">
          <span className="wordmark">Gezinsplan</span>
          <nav className="tabs" aria-label="Weergave">
            <button type="button" aria-pressed={mode === 'overview'} onClick={() => setMode('overview')}>Overzicht</button>
            <button type="button" aria-pressed={mode === 'steps'} onClick={() => setMode('steps')}>Stap voor stap</button>
          </nav>
          <div className="topbar-fill" />
          <button type="button" className="icon-btn" aria-label="Ongedaan maken (Ctrl+Z)" title="Ongedaan maken (Ctrl+Z)" disabled={!store.canUndo} onClick={undo}>
            <FiCornerUpLeft aria-hidden />
          </button>
          <button type="button" className="icon-btn" aria-label="Opnieuw (Ctrl+Shift+Z)" title="Opnieuw (Ctrl+Shift+Z)" disabled={!store.canRedo} onClick={redo}>
            <FiCornerUpRight aria-hidden />
          </button>
          {shared && <SharedDeviceBadge idleMinutes={Math.round(device.policy.idleTimeoutMs / 60_000)} />}
          <StorageBadge
            shared={shared}
            savedAt={store.savedAt}
            saveError={saveError}
            autosaveOff={!!(autosaveBlocked || autosaveConflict || storageUnavailable)}
            fileName={linkedFile?.name ?? null}
            onClick={() => setInfo('privacy')}
          />
          <Menu
            label="Bestand"
            className="btn"
            items={[
              { label: 'Nieuw plan', onSelect: newPlan, disabled: loading },
              { label: 'Openen…', onSelect: openFile, disabled: loading },
              { label: 'Bewaren als bestand', onSelect: () => saveFile(), disabled: readOnly || loading },
              { label: TEXT_EXPORT_ENCRYPTED, onSelect: exportEncrypted, disabled: readOnly || loading },
              { label: 'Voorbeeldplan laden', onSelect: loadExample, separatorBefore: true, disabled: loading },
              { label: 'Exporteren als PNG', onSelect: exportPng, separatorBefore: true },
              { label: 'Exporteren als SVG', onSelect: exportSvg },
              ...(shared
                ? []
                : [{ label: TEXT_PASSKEY_MENU, onSelect: () => setPasskeyOpen(true), separatorBefore: true, disabled: loading || !!storageUnavailable }]),
              { label: 'Over Gezinsplan', onSelect: () => setInfo('over'), separatorBefore: true },
              { label: 'Privacyverklaring', onSelect: () => setInfo('privacy') },
              { label: 'Cookieverklaring', onSelect: () => setInfo('cookies') },
              // In de modus `shared` vervangt "Afmelden en wissen" het gewone wissen (#13): dat wist
              // alles van de origin en beëindigt de sessie, in plaats van alleen het plan.
              shared
                ? { label: TEXT_SHARED_LOGOUT, onSelect: logout, danger: true, separatorBefore: true }
                : { label: 'Gegevens van dit toestel wissen', onSelect: wipe, danger: true, separatorBefore: true, disabled: loading },
            ]}
          />
          <button type="button" className="btn btn-ink" onClick={print} disabled={busy}>
            Afdrukken
          </button>
        </header>

        {mode === 'steps' && !readOnly && <Stepper steps={steps} current={currentStep} onGo={setStep} />}

        <main className={`workspace ${bigPreview ? 'big-preview' : ''}`}>
          <section className="editor-pane" aria-label="Plan bewerken" ref={editorPaneRef} tabIndex={-1}>
            {loading ? (
              // Geen bewerkbare editor vóór het laden: een leeg plan zou het bewaarde overschrijven.
              <p className="loading" role="status">Plan laden…</p>
            ) : readOnly ? (
              <ReadOnlyPanel onClose={closeReadOnly} ownPlanKept={!autosaveBlocked} />
            ) : mode === 'overview' ? (
              <OverviewView onLoadExample={loadExample} />
            ) : (
              <StepView steps={steps} current={currentStep} onGo={setStep} onPrint={print} onExportPng={exportPng} onSaveFile={() => saveFile()} />
            )}
            <footer className="legal">
              <button type="button" className="link-btn inline muted" onClick={() => setInfo('privacy')}>Privacy</button>
              <span aria-hidden>·</span>
              <button type="button" className="link-btn inline muted" onClick={() => setInfo('cookies')}>Cookies</button>
              <span aria-hidden>·</span>
              <button type="button" className="link-btn inline muted" onClick={() => setInfo('over')}>Over</button>
              <span className="legal-note">{shared ? TEXT_SHARED_LEGAL_NOTE : 'Je plan blijft op dit toestel. Wij bewaren niets.'}</span>
            </footer>
          </section>

          <section className="preview-pane" aria-label="Afdrukvoorbeeld">
            <div className="preview-bar">
              <span className="preview-label">Afdruk</span>
              <label className="select">
                <span className="sr-only">Papierformaat</span>
                <select value={pageSize} onChange={(e) => setPage(e.target.value as PageSize, orientation)}>
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                </select>
              </label>
              <label className="select">
                <span className="sr-only">Oriëntatie</span>
                <select value={orientation} onChange={(e) => setPage(pageSize, e.target.value as PageOrientation)}>
                  <option value="landscape">Liggend</option>
                  <option value="portrait">Staand</option>
                </select>
              </label>
              <span className="muted small">{page.w} × {page.h} mm</span>
              <div className="topbar-fill" />
              <button type="button" className="icon-btn" onClick={() => setBigPreview((b) => !b)} aria-label={bigPreview ? 'Voorbeeld verkleinen' : 'Voorbeeld vergroten'} title={bigPreview ? 'Verkleinen' : 'Vergroten'}>
                {bigPreview ? <FiMinimize2 aria-hidden /> : <FiMaximize2 aria-hidden />}
              </button>
            </div>
            <PlanPreview
              ref={previewRef}
              plan={plan}
              pageSize={pageSize}
              orientation={orientation}
              onSelect={selectFromPreview}
              activeId={mode === 'steps' && activeStep?.kind === 'domain' ? activeStep.id : null}
            />
            <p className="preview-hint muted small">Klik op een kaart om ernaartoe te gaan.</p>
          </section>
        </main>

        {toast && (
          <div className="toast" role="status">
            <span>{toast}</span>
            {store.canUndo && toast.includes('verwijderd') && (
              <button type="button" className="link-btn inline" onClick={() => { undo(); setToast(null) }}>
                Ongedaan maken
              </button>
            )}
            <button type="button" className="icon-btn small" aria-label="Melding sluiten" onClick={() => setToast(null)}>×</button>
          </div>
        )}

        <InfoDialog
          tab={info}
          onTab={setInfo}
          onClose={() => setInfo(null)}
          onWipe={shared ? logout : wipe}
          shared={shared ? { idleMinutes: Math.round(device.policy.idleTimeoutMs / 60_000) } : null}
        />
        <IdleWarning msLeft={idle.warningMsLeft} onContinue={idle.extend} />
        {passkeyOpen && !shared && (
          <PasskeySettings
            actions={passkeyActions}
            onBackup={() => {
              setPasskeyOpen(false)
              saveFile()
            }}
            onChanged={(on) => notify(on ? TEXT_PASSKEY_ENABLED_NOTICE : TEXT_PASSKEY_DISABLED_NOTICE)}
            onClose={() => setPasskeyOpen(false)}
          />
        )}
        {passphrase && (
          <PassphraseDialog
            request={passphrase.request}
            onEncrypt={encryptForExport}
            onSave={saveEncrypted}
            onSavePlain={savePlainAfterEncrypted}
            onOpen={openWithPassphrase}
            onFail={passphraseFailed}
            onClose={() => setPassphrase(null)}
          />
        )}
      </div>

      {printSrc && (
        <div className="print-area">
          <img src={printSrc} alt="" />
        </div>
      )}
    </PlanContext.Provider>
  )
}

/**
 * Blijvende melding in plaats van de editors bij een plan van een nieuwere versie (spec §4).
 * Waarom de editors weg en niet uitgeschakeld: een bewerkbaar ogend veld dat niets bewaart,
 * misleidt, ook met een schermlezer. Het voorbeeld rechts blijft, net als afdrukken en exporteren.
 */
function ReadOnlyPanel({ onClose, ownPlanKept }: { onClose: () => void; ownPlanKept: boolean }) {
  return (
    <div className="read-only" role="region" aria-labelledby="read-only-title">
      <h2 id="read-only-title">Alleen lezen</h2>
      <p>{TEXT_READ_ONLY}</p>
      {ownPlanKept && <p>Je eigen plan op dit toestel is niet gewijzigd.</p>}
      <button type="button" className="btn" onClick={onClose}>
        Terug naar mijn plan
      </button>
    </div>
  )
}

export default App

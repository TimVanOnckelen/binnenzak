import { t, useLocale } from './i18n'
import { useConfirm } from './components/useConfirm'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FiCornerUpLeft, FiCornerUpRight, FiMessageSquare } from 'react-icons/fi'
import { AppHeader, AppHeaderFill, AppIcon, Button, Checkbox } from '@binnenzak/ui'
import './app.css'
import type { FamilyPlan, PageOrientation, PageSize } from './types'
import { useIsPhone } from './useIsPhone'
import { NEXT_THEME, useTheme, type Theme } from './useTheme'
import { usePlanStore, LOCAL_STORAGE_KEYS } from './usePlanStore'
import { applyPageRule, editAuthors } from '@binnenzak/export'
import { CRYPTO_ERROR_CODES, FILE_EXTENSION, browserWebAuthn, isCryptoError, prfSupport, type CryptoErrorCode } from '@binnenzak/core'
import { emptyPlan, findAspect, pageSizeMm, shrinkPlanImages, stepsFor, stripHtml } from './model'
import {
  cryptoErrorText,
  encryptPlanText,
  formatErrorText,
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
  forgetPasskeysAfterWipe,
  getKeyring,
  isLocked,
  passkeyIsOn,
  passkeysBeforeWipe,
  registerForUnlock,
  takePasskeyOffNotice,
  turnOffPasskey,
  turnOnPasskey,
  unlock,
} from './keyring'
import { OLD_KEY_REASON } from './format/storageMigration'
import { PlanContext, type PlanContextValue } from './components/PlanContext'
import { PlanPreview, type PlanPreviewHandle } from './components/PlanPreview'
import { ViewSwitcher } from './components/ViewSwitcher'
import { bestandsBasis, exporteerWeergave } from './views/exportWeergave'
import { VIEWS, resolveView, type ViewKey } from './views/registry'
import { OverviewView, StepView, Stepper } from './components/Views'
import { Menu } from './components/Menu'
import { Presentatie } from './components/Presentatie'
import { CommentsPanel } from './components/CommentsPanel'
import { InfoDialog, type InfoTab } from './components/InfoDialog'
import { NoticeProvider, NoticeSlot } from './components/Notice'
import { StorageBadge } from './components/StorageBadge'
import { StartScreen } from './components/StartScreen'
import { useRecentPlans, type LastPlan } from './recentPlans'
import { consumeHandoff } from './startHandoff'
import { voorbeeldPlan } from './voorbeeld'
import { SharedDeviceBadge } from './components/SharedDeviceBadge'
import { IdleWarning } from './components/IdleWarning'
import { SessionEnded } from './components/SessionEnded'
import {
  endSharedSession,
  useDeviceSession,
  useDeviceStores,
  useIdleWipe,
  useLicenseSharedEscalation,
  useSessionEndedBroadcast,
  useSharedLifecycle,
  type SessionEndReason,
} from './deviceMode'
import { useNotice } from './components/useNotice'
import { jsonBytes, planSizeLevel, type PlanSizeLevel } from './planSize'
import { useBackupReminder } from './backupReminder'
import { appBuild, appVersion, buildDiagnose, logError, logErrorCode, recentErrors } from './diagnose'
import { isLicenseReadOnly, licenseDeviceMode, licenseNotice, licenseReadOnlyText, useAppLicense } from './license'
import { ReadOnlyList } from './components/ReadingView'
import {
  activeLink,
  canLinkOpenedFile,
  createGezinsplanFileConnector,
  openFileErrorText,
  saveFileErrorNotice,
  type FileLink,
} from './fileStorage'
import {
  textBackupReminder,
  textBackupReminderAction,
  textEncryptedSaved,
  textEncryptedSavedDownloads,
  textExportEncrypted,
  textPassphraseSavePlainConfirm,
  textPasskeyDisabledNotice,
  textPasskeyEnabledNotice,
  textPasskeyMenu,
  textBackupTrimmed,
  textRecovered,
  textRecoveredDelete,
  textRecoveredDeleteConfirm,
  textRecoveredDeleteFailed,
  textRecoveredOld,
  textRecoveredSave,
  textRecoveredSaved,
  textSaveAsNew,
  textSaveFileFailed,
  textSessionEnding,
  textSharedLegalNote,
  textSharedLogout,
  textSharedLogoutConfirm,
  textSharedLogoutConfirmUnsaved,
  textSharedWipeIncomplete,
  textRecoveredMore,
} from './components/texts'

type Mode = 'overview' | 'steps'

const hasContent = (p: FamilyPlan) =>
  !!p.familyMember.name.trim() || p.aspects.some((a) => a.title || a.details.some((d) => stripHtml(d.content)))

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

// Teksten als constanten, zodat ze later makkelijk naar i18n verhuizen.
const textReadOnly = () => formatErrorText('nieuwere-payload')
const textStorageBlocked = () => t('app.storageBlocked')
const textStorageBlockedBroken = () => t('app.storageBlockedBroken')
const textConflict = () => t('app.conflict')
// De lege variant belooft dat er niets achterblijft: alleen als localStorage én IndexedDB
// aantoonbaar leeg zijn. Anders de variant met "Gegevens van dit toestel wissen" (ADR-0007).
const textStorageUnavailable = (deviceContent: boolean) =>
  t(deviceContent ? 'app.storageUnavailable' : 'app.storageUnavailableEmpty')
const textWipeFailed = () => t('app.wipeFailed')
const textExportFailed = () => t('app.exportFailed')
const textSaveFailed = () => t('app.saveFailed')
const textSize = (): Record<Exclude<PlanSizeLevel, 'ok'>, string> => ({
  warn: t('app.sizeWarn'),
  over: t('app.sizeOver'),
})
const textImagesRemoved = (n: number) => t('app.imagesRemoved', { n })
const textPdfReady = () => t('pdf.klaar')
const textPdfFailed = () => t('pdf.mislukt')
const textPdfOnlyMindmap = () => t('pdf.alleenMindmap')
const textPdfTooSmall = () => t('pdf.tekstTeKlein')
const textPdfReplaced = (chars: string[]) => t('pdf.tekensVervangen', { tekens: chars.join(' ') })
const textStorageBlockedEncrypted = () => t('versleuteling.storageBlockedEncrypted')
const textStartOver = () => t('versleuteling.startOver')
const textStartOverConfirm = () => t('versleuteling.startOverConfirm')

function App() {
  useLocale() // een taalwissel zonder herladen tekent de hele app opnieuw (#83)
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
  // De licentie legt `shared` op (#19, ADR-0007): het plan meteen van het scherm, alles wissen
  // en herladen in `shared`. Hier en niet in PlanApp: zo wordt PlanApp afgebroken en bewaart
  // usePlanStore niets meer in IndexedDB.
  const escalating = useLicenseSharedEscalation(policy, licenseDeviceMode(useAppLicense()))
  if (policy.mode === 'shared' && sessionEnded)
    return <SessionEnded reason={endReason ?? 'afgemeld'} wipeIncomplete={startWipe?.ok === false} />
  if (ending || escalating) return <p className="loading" role="status">{textSessionEnding()}</p>
  const app = <PlanApp onEndSession={endSession} />
  // Waarom niet in `shared` (#13, versleuteling.md §7 punt 12): daar is er geen IndexedDB en dus
  // geen sleutelopslag. KeyGate roept getKeyring() aan, wat de sleutel-DB zou aanmaken.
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
  if (state === 'bezig') return <p className="loading" role="status">{t('app.planLaden')}</p>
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
  // Licentie (#19, B-15): in `readonly` geen bewerken, wel openen, afdrukken en exporteren
  // (ook "Bewaren als bestand"). Zonder aanmelding altijd `gratis` (B-10).
  const license = useAppLicense()
  const licenseReadOnly = isLicenseReadOnly(license)
  const store = usePlanStore(stores.store, stores.storage, { licenseReadOnly })
  const { plan, update, replace, undo, redo, loadRemovedImages, saveError, readOnly, autosaveBlocked, autosaveConflict, storageUnavailable, storageDeviceContent } = store
  const loading = store.status === 'loading'
  const { notify: showNotice, dismiss: hideNotice, close: closeNotice } = notice

  // Eén licentiemelding (id `licentie`), alleen opnieuw als de tekst verandert: zo blijft een
  // gesloten melding dicht. Geen focus: ze verschijnt bij de start, niet na een handeling.
  const licenseMsg = licenseNotice(license)
  const licenseText = licenseMsg?.text ?? null
  const licenseTone = licenseMsg?.tone ?? null
  useEffect(() => {
    if (licenseText && licenseTone) showNotice({ id: 'licentie', tone: licenseTone, text: licenseText })
    else hideNotice('licentie')
  }, [licenseText, licenseTone, showNotice, hideNotice])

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
    else showNotice({ id: 'plan-size', tone: sizeLevel === 'over' ? 'error' : 'warning', text: textSize()[sizeLevel] })
  }, [sizeLevel, showNotice, hideNotice])

  // A failed autosave must not go unnoticed: the user would think the plan is kept.
  // #12: kon de versleutelde opslag niet starten, dan de melding van die code (versleuteling.md §6).
  // Bij `sleutel-kwijt` biedt de melding "Opnieuw beginnen" aan, na bevestiging.
  const cryptoCode = (CRYPTO_ERROR_CODES as readonly string[]).includes(storageUnavailable ?? '')
    ? (storageUnavailable as CryptoErrorCode)
    : null
  const { wipe: wipeStore } = store
  const startOver = useCallback(() => {
    if (!window.confirm(textStartOverConfirm())) return
    wipeStore().then(
      () => window.location.reload(),
      (error: unknown) => {
        logError('Wissen mislukt', error)
        showNotice({ id: 'wipe', tone: 'error', text: textWipeFailed(), focus: true })
      },
    )
  }, [wipeStore, showNotice])
  useEffect(() => {
    if (saveError) {
      showNotice({
        id: 'autosave',
        tone: 'error',
        text: cryptoCode ? cryptoErrorText(cryptoCode) : storageUnavailable ? textStorageUnavailable(storageDeviceContent) : textSaveFailed(),
        action: cryptoCode === 'sleutel-kwijt' ? { label: textStartOver(), onSelect: startOver } : undefined,
      })
    } else hideNotice('autosave')
  }, [saveError, storageUnavailable, storageDeviceContent, cryptoCode, startOver, showNotice, hideNotice])

  // Autosave staat uit omdat het bewaarde plan niet overschreven mag worden (spec §4, #11).
  useEffect(() => {
    if (autosaveBlocked) {
      const text =
        autosaveBlocked === 'ongeldig'
          ? textStorageBlockedBroken()
          : autosaveBlocked === 'versleuteld'
            ? textStorageBlockedEncrypted()
            : textStorageBlocked()
      showNotice({ id: 'autosave-blocked', tone: 'warning', text })
    } else hideNotice('autosave-blocked')
  }, [autosaveBlocked, showNotice, hideNotice])

  // Een ander tabblad bewaarde dit plan: niet stil verder overschrijven (#11, ADR-0006).
  useEffect(() => {
    if (autosaveConflict) showNotice({ id: 'autosave-conflict', tone: 'error', text: textConflict() })
    else hideNotice('autosave-conflict')
  }, [autosaveConflict, showNotice, hideNotice])

  // Images that were dropped from the autosave (#4): say so once instead of losing them silently.
  useEffect(() => {
    if (loadRemovedImages > 0) showNotice({ id: 'images-removed', tone: 'warning', text: textImagesRemoved(loadRemovedImages) })
  }, [loadRemovedImages, showNotice])
  // B-32: hoogstens 3 back-ups per toestel; viel er een weg, dan zeggen we dat (zonder inhoud).
  const backupTrimmed = store.backupTrimmed
  useEffect(() => {
    if (backupTrimmed) showNotice({ id: 'backups-trimmed', tone: 'info', text: textBackupTrimmed() })
    else hideNotice('backups-trimmed')
  }, [backupTrimmed, showNotice, hideNotice])
  const [mode, setMode] = useState<Mode>('overview')
  // Startscherm (#104, spec startscherm §1): vanzelf bij de start zonder bewaard plan, en later via
  // Bestand > Start. `closed` zodra de gebruiker iets koos.
  const [startMode, setStartMode] = useState<'auto' | 'menu' | 'closed'>('auto')
  const [lastPlan, setLastPlan] = useState<LastPlan | null>(null)
  const [lastPlanGone, setLastPlanGone] = useState(false)
  // Overdracht van de launcher (#106, shell.md §2.3): één keer per pagina gelezen. `handoffGone`:
  // het plan uit de lijst van de launcher staat niet meer op dit toestel; de gebruiker kiest of de
  // verwijzing weg mag. Nooit een titel of ID in de melding (startscherm §10).
  const [handoffKey] = useState(() => consumeHandoff(device.policy.mode))
  const [handoffState, setHandoffState] = useState<'geen' | 'bezig' | 'ok' | 'weg' | 'verwijderd' | 'mislukt'>(() =>
    handoffKey ? 'bezig' : 'geen',
  )
  const handoffStarted = useRef(false)
  const startOpener = useRef<HTMLElement | null>(null)
  const recent = useRecentPlans(shared)
  const phone = useIsPhone()
  const [theme, cycleTheme] = useTheme(device.policy.mode)
  // Melding voor schermlezers na een themawissel: de menuknop sluit, dus anders is er geen terugkoppeling.
  const [themeStatus, setThemeStatus] = useState('')
  const themeName = (th: Theme) => (th === 'light' ? t('app.themaGewijzigdLicht') : th === 'dark' ? t('app.themaGewijzigdDonker') : t('app.themaGewijzigdSysteem'))
  const changeTheme = () => {
    setThemeStatus(themeName(NEXT_THEME[theme]))
    cycleTheme()
  }
  const [step, setStep] = useState(0)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [info, setInfo] = useState<InfoTab | null>(null)
  const [presenting, setPresenting] = useState(false)
  // Eén ding tegelijk (B-72): het plan of het blad, nooit beide naast elkaar. Standaard het plan.
  const [pane, setPane] = useState<'plan' | 'blad'>('plan')
  // Een ander plan (nieuw, geopend, voorbeeld) begint altijd op Schrijven (B-72). Tijdens de render bijgesteld, niet in een effect.
  const [paneVoorPlan, setPaneVoorPlan] = useState(plan.id)
  if (paneVoorPlan !== plan.id) {
    setPaneVoorPlan(plan.id)
    setPane('plan')
  }
  const [commentsOpen, setCommentsOpen] = useState(false)
  // De knop Opmerkingen krijgt de focus terug als het paneel sluit (WCAG 2.4.3).
  const commentsButtonRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  // In de modus `shared` leven de pagina-instellingen alleen in deze state (pageStorage bewaart niets).
  const { pageStorage } = stores
  const [pageSize, setPageSize] = useState<PageSize>(() => (pageStorage.getItem(LOCAL_STORAGE_KEYS[0]) === 'A3' ? 'A3' : 'A4'))
  const [orientation, setOrientation] = useState<PageOrientation>(() =>
    pageStorage.getItem(LOCAL_STORAGE_KEYS[1]) === 'portrait' ? 'portrait' : 'landscape',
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
  const encryptingAt = useRef(0)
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
  // Afdrukken van Boom, Tabel, Kaarten of Levenswiel (#161): geen beeld, maar de HTML zelf met @media print.
  // Bevat de id van het plan waarvoor de afdruk via `print()` bevestigd is, anders null. Zie `.app-weergave` hieronder.
  const [printWeergave, setPrintWeergave] = useState<string | null>(null)
  // 'Elke kaart op een eigen blad' (spec §6.2): alleen in de pagina-state, standaard uit, nooit in het plan.
  const [kaartPerBlad, setKaartPerBlad] = useState(false)
  const previewPaneRef = useRef<HTMLElement>(null)

  /*
   * De weergave (#158, B-56, spec weergaven.md §10). De keuze staat in het plan (`plan.view`) en
   * wisselen gaat via store.setView: één undo-stap, bewaard zoals elke wijziging, maar zonder
   * geschiedenisregel (geen auteurschap in de dossier-PDF, B-57), en nooit in een eigen sleutel
   * op het toestel (ADR-0001, ADR-0007).
   * Waar bewerken geblokkeerd is (alleen-lezen door een nieuwere versie of door de licentie, B-15,
   * of tijdens het laden), werkt de keuze alleen op het scherm: `viewOverride` leeft in het geheugen
   * van dit tabblad en komt nooit in opslag. Waarom ze wegvalt bij een ander document of zodra
   * bewerken weer kan: een keuze voor het ene plan mag nooit een ander plan kleuren, en een
   * bewerkbaar plan toont zijn eigen keuze.
   */
  const viewBlocked = readOnly || licenseReadOnly || loading
  const viewScope = `${plan.id}|${viewBlocked}`
  const [viewOverride, setViewOverride] = useState<{ scope: string; key: ViewKey } | null>(null)
  const shownView = resolveView(viewBlocked && viewOverride?.scope === viewScope ? viewOverride.key : plan.view, VIEWS)
  const ShownView = shownView === 'mindmap' ? undefined : VIEWS.find((v) => v.key === shownView)?.Component
  const chooseView = (key: ViewKey) => {
    if (viewBlocked) setViewOverride({ scope: viewScope, key })
    else store.setView(key)
  }

  const setPage = (size: PageSize, o: PageOrientation) => {
    setPageSize(size)
    setOrientation(o)
    try {
      pageStorage.setItem(LOCAL_STORAGE_KEYS[0], size)
      pageStorage.setItem(LOCAL_STORAGE_KEYS[1], o)
    } catch {
      // Een instelling die niet bewaard kan worden, is geen reden om het formaat niet te wijzigen.
    }
  }

  // Modus "gedeeld toestel" (#13): restanten die bij de start niet gewist konden worden.
  const startWipeFailed = device.startWipe?.ok === false
  useEffect(() => {
    if (startWipeFailed) showNotice({ id: 'start-wipe', tone: 'error', text: textSharedWipeIncomplete() })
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
  // waarschuwing verdwijnen. Dat tabblad wist zich na zijn eigen inactiviteit. Activiteit wordt niet
  // gedeeld (B-46): wie in twee tabbladen werkt, krijgt in het stille tabblad een waarschuwing en
  // kiest daar 'Ik werk verder'.
  const endIdle = useCallback(() => endSession('tabblad'), [endSession])
  const idle = useIdleWipe(shared, device.policy.idleTimeoutMs, endIdle)
  // Diagnoserapport zonder inhoud (#30, B-16): alleen naar het klembord, nooit naar een server.
  const copyDiagnose = async () => {
    const prf = await prfSupport(browserWebAuthn()).catch(() => null)
    const report = buildDiagnose({
      version: appVersion(),
      build: appBuild(),
      userAgent: navigator.userAgent,
      connector: shared ? 'geheugen' : linkedFile ? 'indexeddb+bestand' : 'indexeddb',
      license:
        license.kind === 'gratis'
          ? { kind: 'gratis' }
          : { kind: 'organisatie', state: license.status.state, reason: license.status.reason },
      deviceMode: device.policy.mode,
      prf,
      fileSystemAccess: 'showOpenFilePicker' in window,
      errors: recentErrors(),
    })
    try {
      await navigator.clipboard.writeText(report)
      notify(t('app.diagnoseGekopieerd'))
    } catch {
      logErrorCode('Diagnose kopiëren mislukt', 'klembord-mislukt')
      notice.notify({ id: 'diagnose', tone: 'error', text: t('app.diagnoseMislukt'), focus: true })
    }
  }
  const logout = () => {
    if (!window.confirm(unsavedWork ? textSharedLogoutConfirmUnsaved() : textSharedLogoutConfirm())) return
    endSession('afgemeld')
  }

  // Back-upherinnering (#17, B-03): alleen in de gratis, lokale versie. Niet in `shared` (daar
  // staat niets blijvend; pageStorage is dan NO_STORAGE) en niet tijdens laden of alleen-lezen.
  // Cloudopslag bestaat nog niet in de app; zodra ze er is, geeft de opslagkeuze hier 'cloud'.
  const backup = useBackupReminder({
    enabled: !shared && !loading && !readOnly,
    storage: pageStorage,
    storageKind: 'local',
    plan: store.documentPlan,
  })

  // Bevestigingen zijn gewone Notices in de paginastroom (#134): geen vaste laag, geen tijdslimiet (WCAG 2.2.1).
  const notify = useConfirm(notice, undo, store.documentPlan)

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
    const base = saved ? textRecoveredSaved() : recoveredCopy.reason === OLD_KEY_REASON ? textRecoveredOld() : textRecovered()
    showNotice({
      id,
      tone: 'warning',
      text: recoveredMore > 0 ? base + textRecoveredMore(recoveredMore) : base,
      action: {
        label: textRecoveredSave(),
        onSelect: () => {
          files.save(recoveredCopy.text, { name: `gezinsplan-kopie${FILE_EXTENSION}` }).then(() => {
            // De melding blijft staan (met de focus op dezelfde knop) en zegt dat het gelukt is;
            // de kopie op dit toestel verdwijnt pas als de gebruiker dat zelf kiest.
            hideNotice('save-file')
            setSavedCopy(recoveredCopy)
          }, (error: unknown) => {
            if (!saveFileErrorNotice(error)) return
            logError('Kopie bewaren mislukt', error)
            showNotice({ id: 'save-file', tone: 'error', text: textSaveFileFailed(), focus: true })
          })
        },
      },
      // Zonder id (back-ups niet leesbaar) kunnen we ze niet gericht verwijderen; dan blijft
      // alleen 'Gegevens van dit toestel wissen'.
      actions: recoveredCopy.id === undefined ? [] : [{
        label: textRecoveredDelete(),
        onSelect: () => {
          if (!window.confirm(textRecoveredDeleteConfirm())) return
          // Vooraf loslaten: zo haalt de effect deze melding niet weg via hideNotice (zonder
          // focusherstel) als ze vóór de `then` hieronder opnieuw loopt.
          shownRecovered.current = null
          deleteRecovered(recoveredCopy).then(() => {
            // Via close, niet via hideNotice: de knop met de focus verdwijnt, en de focus mag
            // niet op <body> vallen (WCAG 2.4.3).
            closeNotice(id)
            hideNotice('recovered-delete')
            notify(t('app.deKopieIsVanDit'))
          }, (error: unknown) => {
            shownRecovered.current = id
            logError('Kopie verwijderen mislukt', error)
            showNotice({ id: 'recovered-delete', tone: 'error', text: textRecoveredDeleteFailed(), focus: true })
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
    !hasContent(store.documentPlan) || window.confirm(t('app.confirmDiscard', { what }))

  const newPlan = () => {
    if (!confirmDiscard(t('app.eenNieuwLeegPlanStarten'))) return
    replace(emptyPlan())
    setStep(0)
    setMode('overview')
    if (startMode !== 'closed') closeStart()
  }

  // Het voorbeeld opent als niet-opgeslagen plan, zonder iets te bewaren (#104).
  const startExample = () => {
    if (!confirmDiscard(t('app.hetVoorbeeldplanLaden'))) return
    store.openExample(voorbeeldPlan())
    setStep(0)
    setMode('overview')
    closeStart()
  }

  const continueLast = async () => {
    if (!lastPlan) return
    if (lastPlan.key === store.storedId && lastPlan.key === store.documentId && !store.isExample) return closeStart()
    // Het voorbeeld is nooit bewaard en wordt hier niet bevestigd: er gaat niets van de gebruiker verloren.
    if (!store.isExample && !confirmDiscard(t('start.verder'))) return
    // Een openstaande autosave van het huidige plan eerst wegschrijven, anders gaat die wijziging verloren.
    await store.flushSave()
    const result = await store.openStored(lastPlan.key)
    if (result === 'ok') {
      setStep(0)
      return closeStart()
    }
    if (result === 'niet-gevonden') {
      setLastPlanGone(true)
      setLastPlan(await recent.find(peekStored, keepRef))
      return
    }
    notice.notify({ id: 'open', tone: 'error', text: t('melding.openFailed'), focus: true })
  }

  const clearRecent = () => {
    // Zoals voorheen: de knop verbergt "Verder" ook als het wissen van de lijst mislukte. Alleen
    // de foutnaam gaat naar de log (ADR-0001).
    void recent
      .clear()
      .catch((error: unknown) => logError('Recente plannen wissen mislukt', error))
      .then(() => setLastPlan(null))
  }

  const fileName = (ext: string) =>
    `${(plan.familyMember.name || 'plan').trim().replace(/[^\p{L}\p{N}_-]+/gu, '-')}-gezinsplan.${ext}`

  const showFileSaveError = (error: unknown) => {
    const shown = saveFileErrorNotice(error)
    // Annuleren is geen fout; anders alleen de naam loggen, nooit een bestandsnaam (ADR-0001).
    if (!shown) return
    logError('Bewaren als bestand mislukt', error)
    notice.notify({
      id: 'save-file',
      tone: 'error',
      text: shown.text,
      focus: true,
      action: shown.offerSaveAsNew ? { label: textSaveAsNew(), onSelect: () => saveFile(true) } : undefined,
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
      logError('Bewaren als bestand mislukt', error)
      notice.notify({ id: 'save-file', tone: 'error', text: textSaveFileFailed(), focus: true })
      return
    }
    const docId = store.documentId
    const savedPlan = store.documentPlan
    const target = asNew ? null : linkedFile
    // Tijdstip van de momentopname: wijzigingen tijdens het bewaren zitten niet in het bestand.
    // eslint-disable-next-line react-hooks/purity -- draait in een klik-handler, niet tijdens het renderen (react-hooks 7.1 ziet dat niet)
    const snapshotAt = Date.now()
    // Met een gekoppeld bestand (Chrome, Edge): terugschrijven met ifMatch, zodat een wijziging
    // van elders niet stil overschreven wordt. Anders de kiezer, of een download (Safari, iOS).
    const saving = target
      ? files.save(text, { ref: target, ifMatch: target.etag })
      : files.save(text, { name: fileName(FILE_EXTENSION.slice(1)) })
    saving.then(
      (ref) => {
        hideNotice('save-file')
        setFileSavedPlan(savedPlan)
        // Een back-up als bestand telt als export; een PNG of SVG is geen back-up.
        closeNotice('backup-reminder')
        backup.exported(snapshotAt)
        if (files.hasHandle(ref)) {
          setFileLink({ ref, docId })
          notify(t('app.bewaardAlsBestand'))
        } else {
          notify(t('app.bewaardAlsBestandInJe'))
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
    logError('Versleuteld bewaren mislukt', error)
    notice.notify({ id: 'save-file', tone: 'error', text: shown.text, focus: true })
  }

  const encryptForExport = async (zin: string): Promise<string> => {
    // Dezelfde gesaniteerde tekst als "Bewaren als bestand" (#4, #51), daarna versleuteld.
    encryptingPlan.current = store.documentPlan
    encryptingAt.current = Date.now()
    return encryptPlanText(store.fileText(), zin)
  }

  // Binnen de klik op "Bestand bewaren": geen await vóór files.save (gebruikersgebaar).
  // Een neutrale bestandsnaam: de naam van het kind zou anders leesbaar naast de ciphertext
  // staan (versleuteling.md §1.2 punt 7, bestandsnamen blijven zichtbaar).
  // Nooit gekoppeld (setFileLink): een latere "Bewaren als bestand" zou het anders als klare
  // tekst overschrijven.
  const saveEncrypted = (text: string) => {
    const savedPlan = encryptingPlan.current
    const snapshotAt = encryptingAt.current
    encryptingPlan.current = null
    files.save(text, { name: `gezinsplan-versleuteld${FILE_EXTENSION}` }).then((ref) => {
      hideNotice('save-file')
      if (savedPlan) setFileSavedPlan(savedPlan)
      // Een versleuteld bestand is ook een back-up (#17, B-03): anders blijft de herinnering
      // aandringen op een klare kopie, net wat §4.1 wil vermijden.
      closeNotice('backup-reminder')
      backup.exported(snapshotAt)
      notify(files.hasHandle(ref) ? textEncryptedSaved() : textEncryptedSavedDownloads())
    }, showEncryptedSaveError)
  }

  const savePlainAfterEncrypted = () => {
    if (!window.confirm(textPassphraseSavePlainConfirm())) return
    setPassphrase(null)
    saveFile(true, true)
  }

  const openWithPassphrase = async (zin: string) => {
    const text = passphrase?.fileText
    if (text === undefined) return
    const opened = await openEncryptedText(text, zin)
    await openOpened(opened, true)
    // Geopend vanaf het startscherm (#104): net als bij een gewoon bestand naar het plan gaan.
    if (startMode !== 'closed') closeStart()
    setFileLink(null)
  }

  const passphraseFailed = (error: unknown) => {
    const opening = passphrase?.request.mode === 'open'
    setPassphrase(null)
    logError(opening ? 'Openen mislukt' : 'Versleutelen mislukt', error)
    const text = isCryptoError(error) ? cryptoErrorText(error.code) : opening ? openFileErrorText(error) : textSaveFileFailed()
    if (text) notice.notify({ id: opening ? 'open' : 'save-file', tone: 'error', text, focus: true })
  }

  // Een kopie zonder opmerkingen en geschiedenis (#24), voor wie buiten het team staat. Altijd een
  // nieuw bestand en nooit de koppeling met het werkbestand: het is geen back-up van het plan.
  const saveCopyWithoutComments = () => {
    if (readOnly || loading) return
    // Kwam het plan uit een versleuteld bestand, dan is deze kopie klare tekst: alleen na een
    // expliciete keuze (#12, versleuteling.md §4.1, geen stille klare kopie).
    if (store.fromEncryptedFile && !window.confirm(textPassphraseSavePlainConfirm())) return
    let text: string
    try {
      text = store.fileText({ withoutComments: true })
    } catch (error) {
      logError('Bewaren als bestand mislukt', error)
      notice.notify({ id: 'save-file', tone: 'error', text: textSaveFileFailed(), focus: true })
      return
    }
    files.save(text, { name: fileName(FILE_EXTENSION.slice(1)) }).then(() => {
      hideNotice('save-file')
      notify(t('opmerkingen.kopieZonderBewaard'))
    }, showFileSaveError)
  }

  // De knop in de melding roept de nieuwste saveFile aan, zonder dat de melding bij elke render opnieuw getoond wordt.
  const saveFileRef = useRef(saveFile)
  useEffect(() => {
    saveFileRef.current = saveFile
  })
  const backupDue = backup.due
  useEffect(() => {
    if (!backupDue) {
      hideNotice('backup-reminder')
      return
    }
    showNotice({
      id: 'backup-reminder',
      tone: 'info',
      text: textBackupReminder(),
      action: { label: textBackupReminderAction(), onSelect: () => saveFileRef.current() },
    })
  }, [backupDue, showNotice, hideNotice])

  const showOpenError = (error: unknown) => {
    const text = openFileErrorText(error)
    if (!text) return
    // Alleen de code of naam loggen: nooit iets uit het bestand (ADR-0001, spec §7).
    logError('Openen mislukt', error)
    notice.notify({ id: 'open', tone: 'error', text, focus: true })
  }

  const editorPaneRef = useRef<HTMLElement>(null)

  const autoStart = startMode === 'auto' && !loading && store.startedEmpty === true && store.recovered.length === 0 && !readOnly
  const showStart = autoStart || startMode === 'menu'
  // De presentatie hoort bij een open plan; op het startscherm is er niets om te tonen.
  const showPresentatie = presenting && !showStart
  // Het startscherm verdwijnt: de focus gaat naar het plan, niet naar <body> (WCAG 2.4.3).
  const closeStart = (toOpener = false) => {
    setStartMode('closed')
    // Een plan opent altijd op Schrijven: het blad verbergt de editor, en de focus moet ergens zichtbaar landen.
    setPane('plan')
    requestAnimationFrame(() => {
      const opener = startOpener.current
      if (toOpener && opener?.isConnected) opener.focus()
      else editorPaneRef.current?.focus()
    })
  }
  const openStart = () => {
    startOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setStartMode('menu')
  }
  useEffect(() => {
    if (startMode !== 'menu') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // Escape is dan bedoeld voor een open dialoog of menu, niet voor het startscherm.
      if (document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return
      closeStart(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // closeStart leest alleen refs en een setter.
  }, [startMode])

  // Onthoud dat dit plan bewaard staat (na openen, eerste bewaring of een ander document), niet
  // bij elke autosave: het id verandert dan niet (spec §4.4). Nooit in `shared`, nooit het voorbeeld.
  const storedId = store.storedId
  useEffect(() => {
    if (storedId && !shared) recent.remember(storedId)
  }, [storedId, shared, recent])

  // Wat "Verder met je laatste plan" toont, gelezen als het startscherm opent (spec §5.4).
  const { peekStored } = store
  // De verwijzing van de overdracht niet stil weghalen zolang ze loopt of mislukte: de gebruiker
  // kiest (#106). Ook terwijl ze nog loopt: het startscherm kan al open staan en "Verder" zoeken.
  const keepRef = handoffState === 'bezig' || handoffState === 'weg' || handoffState === 'mislukt' ? handoffKey : null
  useEffect(() => {
    if (!showStart) return
    let cancelled = false
    void recent.find(peekStored, keepRef).then((found) => {
      if (!cancelled) setLastPlan(found)
    })
    return () => {
      cancelled = true
    }
  }, [showStart, recent, peekStored, keepRef])

  // Open het plan dat de launcher doorgaf, zodra de opslag geladen is (shell.md §2.3).
  useEffect(() => {
    if (!handoffKey || loading || shared || handoffStarted.current) return
    handoffStarted.current = true
    void (async () => {
      if (handoffKey === store.storedId && handoffKey === store.documentId && !store.isExample) {
        setHandoffState('ok')
        if (startMode !== 'closed') closeStart()
        return
      }
      const result = await store.openStored(handoffKey)
      if (result === 'ok') {
        setHandoffState('ok')
        setStep(0)
        setMode('overview')
        closeStart()
        return
      }
      if (result === 'niet-gevonden') {
        setHandoffState('weg')
        setStartMode('menu')
        return
      }
      setHandoffState('ok')
      notice.notify({ id: 'open', tone: 'error', text: t('melding.openFailed'), focus: true })
    })()
    // Eén keer (handoffStarted), zodra de opslag klaar is: store, startMode en notice van dat
    // moment volstaan, en een nieuwe run bij elke wijziging ervan zou het plan opnieuw openen.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bewust alleen bij de start
  }, [handoffKey, loading, shared])

  const forgetHandoff = () => {
    if (!handoffKey) return
    void recent.forget(handoffKey).then((ok) => setHandoffState(ok ? 'verwijderd' : 'mislukt'))
  }

  // Het voorbeeld is niet opgeslagen: zeg dat, ook voor een schermlezer (melding is een live region).
  const isExample = store.isExample
  useEffect(() => {
    if (isExample) showNotice({ id: 'voorbeeld', tone: 'info', text: t('voorbeeld.melding') })
    else hideNotice('voorbeeld')
  }, [isExample, showNotice, hideNotice])
  // Terug naar het eigen plan: de melding klopt dan niet meer, en de focus mag niet op <body> vallen (WCAG 2.4.3, 4.1.3).
  const closeReadOnly = () => {
    store.closeReadOnly()
    hideNotice('read-only')
    setPane('plan')
    requestAnimationFrame(() => editorPaneRef.current?.focus())
  }

  const openOpened = async (opened: OpenedPlan, fromEncryptedFile = false) => {
    if (opened.readOnly) {
      // De herkomst hoort bij het alleen-lezen plan zelf (§4.1): de store houdt ze bij, ook na
      // herladen en via "Verder", en zet ze terug bij sluiten, wissen of een ander plan.
      store.openReadOnly(opened.plan, { fromEncryptedFile })
      notice.notify({ id: 'read-only', tone: 'warning', text: textReadOnly(), focus: true })
    } else {
      setBusy(true)
      try {
        // Afbeeldingen uit een bestand van elders verkleinen tot 1600 px (ADR-0003 punt 6).
        // Faalt nooit: een afbeelding die niet verkleind kan worden, blijft zoals ze is.
        replace(await shrinkPlanImages(opened.plan), opened.meta, { fromEncryptedFile })
      } catch (error) {
        // Verkleinen mislukt (bv. DOMParser of structuredClone): laad het al gesanitiseerde plan ongewijzigd.
        logError('Verkleinen mislukt', error)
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
    if (!confirmDiscard(t('app.eenPlanOpenen'))) return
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
        if (startMode !== 'closed') closeStart()
        // Het geopende bestand onthouden, zodat "Bewaren als bestand" ernaar terugschrijft.
        setFileLink(files.hasHandle(ref) && canLinkOpenedFile(text, opened) ? { ref, docId: opened.plan.id } : null)
      },
      showOpenError,
    )
  }

  const run = async (fn: () => Promise<void>, failed = textExportFailed) => {
    setBusy(true)
    try {
      await fn()
    } catch (error) {
      logError('Exporteren mislukt', error)
      notice.notify({ id: 'export', tone: 'error', text: failed(), focus: true })
    } finally {
      setBusy(false)
    }
  }
  // Geen stille klare kopie (#12, versleuteling.md §4.1): een PNG, een SVG en een afdruk (ook
  // "Opslaan als PDF") zijn onversleutelde kopieën van het plan. Kwam het getoonde plan uit een
  // versleuteld bestand, dan pas na dezelfde expliciete keuze als bij "Bewaren als bestand".
  // Waarom bij twijfel vragen: het eigen plan uit een versleuteld bestand telt ook mee als er een
  // alleen-lezen plan getoond wordt; een vraag te veel kost minder dan een stille klare kopie.
  const plainCopyAllowed = () =>
    !(store.fromEncryptedFile || store.readOnlyFromEncryptedFile) || window.confirm(textPassphraseSavePlainConfirm())
  // Een nieuwe weergave gaat via dezelfde exportlogica als de mindmap (views/exportWeergave.ts), met de volledige inhoud.
  const exportWeergave = async (formaat: 'png' | 'svg') => {
    const node = previewPaneRef.current?.querySelector<HTMLElement>('.view-pane')
    if (node) await exporteerWeergave(node, formaat, bestandsBasis(plan.familyMember.name), page.w)
  }
  const exportPng = () => {
    if (plainCopyAllowed()) void run(async () => (ShownView ? exportWeergave('png') : previewRef.current?.exportPng()))
  }
  const exportSvg = () => {
    if (plainCopyAllowed()) void run(async () => (ShownView ? exportWeergave('svg') : previewRef.current?.exportSvg()))
  }

  // PDF voor het dossier (#28, B-02). Auteur: wie het plan bewerkte; opmerkingen tellen niet (voorstel,
  // de PO beslist; docs/specs/pdf-export.md). Een e-mailadres als naam wordt in dossierPdf geweigerd.
  const exportPdf = () => {
    // Waarom een eigen melding: de dossier-PDF bestaat (nog) alleen voor de mindmap. Een algemene
    // foutmelding laat de begeleider denken dat er iets stuk is (WCAG 3.3.3, review #161).
    if (ShownView) {
      notice.notify({ id: 'export', tone: 'info', text: textPdfOnlyMindmap(), focus: true })
      return
    }
    if (!plainCopyAllowed()) return
    const authors = editAuthors(store.fileHistory, t('geschiedenis.bewerkt'))
    for (const id of ['pdf', 'pdf-klein', 'pdf-tekens']) notice.dismiss(id)
    void run(async () => {
      const result = await previewRef.current?.exportPdf({
        authors,
        // Vóór de download: de export blijft mogelijk, maar de gebruiker weet dat de tekst klein wordt.
        onTooSmall: () => notice.notify({ id: 'pdf-klein', tone: 'warning', text: textPdfTooSmall() }),
      })
      // Waarom ook een stille return een fout is: zonder indeling of blad is er niets gedownload (WCAG 4.1.3).
      if (!result) {
        notice.notify({ id: 'export', tone: 'error', text: textPdfFailed(), focus: true })
        return
      }
      // Waarom een waarschuwing: een naam als Şeyma staat op het blad als Seyma. In een dossierstuk mag
      // dat niet ongemerkt gebeuren (review #28). Het bericht blijft lokaal en noemt alleen de tekens.
      if (result.replaced.length) {
        notice.notify({ id: 'pdf-tekens', tone: 'warning', text: textPdfReplaced(result.replaced), focus: true })
      }
      // Statusmelding (WCAG 4.1.3): in de beleefde live-regio van de meldingen, zonder de focus te verplaatsen.
      notice.notify({ id: 'pdf', tone: 'info', text: textPdfReady() })
    }, textPdfFailed)
  }

  // Printing uses a print-resolution image of the sheet so paper matches the preview exactly.
  const print = () => {
    if (!plainCopyAllowed()) return
    // De nieuwe weergaven drukken zichzelf af (app.css, @media print): geen beeld nodig.
    if (ShownView) return setPrintWeergave(plan.id)
    return run(async () => {
      const src = await previewRef.current?.renderPng()
      if (src) setPrintSrc(src)
    })
  }
  useEffect(() => {
    if (!printSrc && !printWeergave) return
    // Via CSSOM instead of a <style> element: the CSP blocks inline styles (#2, src/pageRule.ts).
    const removePageRule = applyPageRule(pageSize, orientation)
    const after = () => {
      setPrintSrc(null)
      setPrintWeergave(null)
    }
    window.addEventListener('afterprint', after, { once: true })
    // Waarom ook bij focus en na een minuut: iOS Safari en sommige WebViews sturen `afterprint` niet
    // betrouwbaar. De bevestiging mag niet blijven gelden voor een latere Ctrl+P (ADR-0012, review #161).
    let fallback: ReturnType<typeof setTimeout> | undefined
    const t = setTimeout(() => {
      window.print()
      window.addEventListener('focus', after, { once: true })
      fallback = setTimeout(after, 60_000)
    }, 50)
    return () => {
      clearTimeout(t)
      clearTimeout(fallback)
      window.removeEventListener('afterprint', after)
      window.removeEventListener('focus', after)
      removePageRule()
    }
  }, [printSrc, printWeergave, pageSize, orientation])

  // Na "Opnieuw beginnen" op het ontgrendelscherm herlaadt de pagina. Pas hier kan de app zeggen
  // dat de passkey uit staat, met dezelfde melding als na "Gegevens van dit toestel wissen"
  // (§11 punt 13). Waarom: die bescherming mag niet stil wegvallen (ADR-0004, B-04). De vlag
  // wordt bij het lezen gewist, dus de melding komt één keer. Niet in `shared`: daar is er
  // geen sleutel en dus geen passkey.
  useEffect(() => {
    if (shared || !takePasskeyOffNotice()) return
    showNotice({
      id: 'wipe',
      tone: 'warning',
      text: t('app.gewistPasskeyUit'),
      focus: true,
      action: { label: textPasskeyMenu(), onSelect: () => setPasskeyOpen(true) },
    })
  }, [shared, showNotice])

  const wipe = async () => {
    // Wissen neemt ook de sleutel mee, en dus de passkey (spec §11 punt 13). De volgende
    // schrijfactie maakt een sleutel zonder passkey. Waarom dat vooraf en achteraf gezegd moet
    // worden: de gebruiker koos de passkey bewust (bv. tegen anderen met hetzelfde
    // browserprofiel); die bescherming mag niet stil wegvallen (ADR-0004, B-04).
    // Waarom niet automatisch een passkey voor de nieuwe sleutel: dat vraagt een nieuwe
    // bevestiging met Hello, Touch ID of Face ID, en na "Passkey kwijt?" kan dat niet eens.
    // Alleen in de persoonlijke modus (in `shared` is dit "Afmelden"), waar KeyGate de
    // sleutelring al aanmaakte.
    const keyring = getKeyring()
    const passkeys = await passkeysBeforeWipe(keyring)
    const withPasskey = passkeys === null || passkeys.length > 0
    if (!window.confirm(t(withPasskey ? 'app.allesWissenMetPasskey' : 'app.allesWatGezinsplanOpDit'))) return
    setPageSize('A4')
    setOrientation('landscape')
    setStep(0)
    setMode('overview')
    setInfo(null)
    try {
      // Eerst de herinnering: anders telt het nieuwe, lege plan als wijziging en schrijft ze
      // het back-uptijdstip meteen terug (#17).
      backup.reset()
      // De lijst met recente plannen hoort bij de gegevens van dit toestel (#104).
      // Waarom best effort: mislukt dit, dan moeten de plannen, de sleutel en localStorage toch
      // gewist worden; anders blijft op een gedeeld toestel net het belangrijkste staan. De fout
      // wordt daarna wel gemeld, zodat er geen vals "alles gewist" verschijnt. Alleen de
      // foutnaam gaat naar de log, nooit de melding (ADR-0001).
      let recentFailed = false
      try {
        await recent.clear()
      } catch (error) {
        recentFailed = true
        logError('Recente plannen wissen mislukt', error)
      }
      // Het startscherm kan open staan: de titel (vaak een kindnaam) mag er niet blijven staan.
      setLastPlan(null)
      setLastPlanGone(false)
      // Wist ook de pagina-instellingen uit localStorage.
      await store.wipe()
      if (withPasskey) {
        if (passkeys) await forgetPasskeysAfterWipe(keyring, passkeys)
        // Een melding die blijft staan (geen toast): dit gaat over de bescherming van het
        // volgende plan, en mag niet ongemerkt voorbijgaan.
        notice.notify({
          id: 'wipe',
          tone: 'warning',
          text: t('app.gewistPasskeyUit'),
          focus: true,
          action: { label: textPasskeyMenu(), onSelect: () => setPasskeyOpen(true) },
        })
      } else if (!recentFailed) notify(t('app.alleGegevensOpDitToestel'))
      if (recentFailed) {
        // Een eigen id: de melding over de passkey (id 'wipe') moet ook blijven staan.
        notice.notify({ id: 'wipe-recent', tone: 'error', text: t('app.wipeRecentFailed'), focus: !withPasskey })
      }
    } catch (error) {
      logError('Wissen mislukt', error)
      notice.notify({ id: 'wipe', tone: 'error', text: textWipeFailed(), focus: true })
    }
  }

  const selectFromPreview = (aspectId: string) => {
    const found = findAspect(plan, aspectId)
    const top = found?.parent ?? found?.aspect
    if (!top) return
    if (mode === 'steps') {
      setStep(steps.findIndex((s) => s.kind === 'domain' && s.id === top.id))
      setPane('plan')
    } else {
      setPane('plan')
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
      {/*
        * `.app-weergave` maakt de app op papier zichtbaar (app.css, @media print). Waarom alleen tijdens een
        * afdruk die via `print()` liep, en niet zolang een nieuwe weergave getoond wordt: Ctrl+P of het
        * browsermenu gaat niet langs `plainCopyAllowed()`. Een plan uit een versleuteld bestand zou zo zonder
        * bevestiging als klare kopie op papier of in een PDF belanden (ADR-0001, ADR-0004, ADR-0012). Zonder
        * de klasse geeft de browserprint een leeg blad, net als bij de mindmap. De plan-id erbij: een
        * bevestiging voor het ene plan geldt nooit voor een ander plan dat intussen geopend werd.
        */}
      {/*
        * Tijdens de presentatie (#35) is de app eronder inert en onzichtbaar. Waarom: daarin staan de naam
        * en de foto van de jongere (editor en voorbeeld). Een overlay met aria-modal sluit die niet af voor
        * Tab of de virtuele cursor van een schermlezer; `inert` wel. De presentatie en de inactiviteits-
        * waarschuwing staan daarom buiten deze div: een inerte voorouder zou ook hen onbereikbaar maken.
        */}
      <div
        className={`app${ShownView && printWeergave === plan.id ? ' app-weergave' : ''}${showPresentatie ? ' app-presenteert' : ''}`}
        inert={showPresentatie}
      >
        <AppHeader name="Gezinsplan">
          {/* Op het startscherm geen bewerkknoppen: er is geen open plan (#135). */}
          {!showStart && (
            <div className="tabs pane-switch" role="group" aria-label={t('app.toon')}>
              <Button variant="bare" aria-pressed={pane === 'plan'} onClick={() => setPane('plan')}>{t('app.paneelPlan')}</Button>
              <Button variant="bare" aria-pressed={pane === 'blad'} onClick={() => setPane('blad')}>{t('app.paneelBlad')}</Button>
            </div>
          )}
          <AppHeaderFill />
          {!showStart && (
            <>
              <Button variant="icon" aria-label={t('app.ongedaanMakenCtrlZ')} title={t('app.ongedaanMakenCtrlZ')} disabled={!store.canUndo} onClick={undo}>
                <AppIcon icon={FiCornerUpLeft} size={16} />
              </Button>
              <Button variant="icon" aria-label={t('app.opnieuwCtrlShiftZ')} title={t('app.opnieuwCtrlShiftZ')} disabled={!store.canRedo} onClick={redo}>
                <AppIcon icon={FiCornerUpRight} size={16} />
              </Button>
              <Button ref={commentsButtonRef} variant="icon" aria-label={t('opmerkingen.open')} title={t('opmerkingen.open')} aria-expanded={commentsOpen} disabled={loading} onClick={() => setCommentsOpen((o) => !o)}>
                <AppIcon icon={FiMessageSquare} size={16} />
              </Button>
            </>
          )}
          {shared && <SharedDeviceBadge idleMinutes={Math.round(device.policy.idleTimeoutMs / 60_000)} />}
          {!showStart && (
            <StorageBadge
              shared={shared}
              savedAt={store.savedAt}
              saveError={saveError}
              autosaveOff={!!(autosaveBlocked || autosaveConflict || storageUnavailable)}
              fileName={linkedFile?.name ?? null}
              onClick={() => setInfo('privacy')}
            />

          )}
          <Menu
            label={t('app.bestand')}
            variant="default"
            items={[
              { label: t('start.menu'), onSelect: openStart, disabled: loading },
              { label: t('app.nieuwPlan'), onSelect: newPlan, disabled: loading || licenseReadOnly },
              { label: t('app.openen'), onSelect: openFile, disabled: loading },
              { label: t('app.bewarenAlsBestand'), onSelect: () => saveFile(), disabled: readOnly || loading },
              { label: textExportEncrypted(), onSelect: exportEncrypted, disabled: readOnly || loading },
              { label: t('opmerkingen.kopieZonder'), onSelect: saveCopyWithoutComments, disabled: readOnly || loading },
              { label: t('app.voorbeeldplanLaden'), onSelect: startExample, separatorBefore: true, disabled: loading || licenseReadOnly },
              { label: t('app.exporterenAlsPng'), onSelect: exportPng, separatorBefore: true },
              { label: t('app.exporterenAlsSvg'), onSelect: exportSvg },
              { label: t('app.exporterenAlsPdf'), onSelect: exportPdf },
              { label: theme === 'light' ? t('app.themaLicht') : theme === 'dark' ? t('app.themaDonker') : t('app.themaSysteem'), onSelect: changeTheme, separatorBefore: true },
              ...(shared
                ? []
                : [{ label: textPasskeyMenu(), onSelect: () => setPasskeyOpen(true), disabled: loading || !!storageUnavailable }]),
              { label: t('app.overGezinsplan'), onSelect: () => setInfo('over'), separatorBefore: true },
              { label: t('app.privacyverklaring'), onSelect: () => setInfo('privacy') },
              { label: t('app.cookieverklaring'), onSelect: () => setInfo('cookies') },
              { label: t('app.diagnoseKopieren'), onSelect: copyDiagnose },
              // In de modus `shared` vervangt "Afmelden en wissen" het gewone wissen (#13): dat wist
              // alles van de origin en beëindigt de sessie, in plaats van alleen het plan.
              shared
                ? { label: textSharedLogout(), onSelect: logout, danger: true, separatorBefore: true }
                : { label: t('app.toestelWissen'), onSelect: wipe, danger: true, separatorBefore: true, disabled: loading },
            ]}
          />
          {!showStart && !loading && (
            <Button onClick={() => setPresenting(true)}>{t('presentatie.start')}</Button>
          )}
          {!showStart && (
            <Button variant="primary" onClick={print} disabled={busy}>
              {t('app.afdrukken')}</Button>
          )}
        </AppHeader>

        <NoticeSlot />

        {mode === 'steps' && pane === 'plan' && !showStart && !readOnly && !licenseReadOnly && <Stepper steps={steps} current={currentStep} onGo={setStep} />}

        {showStart ? (
          <StartScreen
            storage={shared ? 'gedeeld' : 'lokaal'}
            idleMinutes={Math.round(device.policy.idleTimeoutMs / 60_000)}
            lastPlan={lastPlan}
            lastPlanGone={lastPlanGone}
            handoffGone={handoffState === 'weg' || handoffState === 'verwijderd' || handoffState === 'mislukt' ? handoffState : undefined}
            onForgetHandoff={forgetHandoff}
            canCreate={!licenseReadOnly}
            onBack={startMode === 'menu' ? () => closeStart(true) : undefined}
            onNew={newPlan}
            onOpen={openFile}
            onExample={startExample}
            onContinue={() => void continueLast()}
            onClearList={clearRecent}
            onPrivacy={() => setInfo('privacy')}
          />
        ) : (
        <main className={`workspace toon-${pane}`}>
          <section className="editor-pane" aria-label={t('app.planBewerken')} ref={editorPaneRef} tabIndex={-1} hidden={pane !== 'plan'}>
            {/* Overzicht of stap voor stap: een keuze binnen het plan, dus hier en niet in de kop. */}
            {!loading && !readOnly && !licenseReadOnly && (
              <div className="editor-bar">
                <nav className="tabs" aria-label={t('app.weergave')}>
                  <Button variant="bare" aria-pressed={mode === 'overview'} onClick={() => setMode('overview')}>{t('app.overzicht')}</Button>
                  <Button variant="bare" aria-pressed={mode === 'steps'} onClick={() => setMode('steps')}>{t('app.stapVoorStap')}</Button>
                </nav>
              </div>
            )}
            {loading ? (
              // Geen bewerkbare editor vóór het laden: een leeg plan zou het bewaarde overschrijven.
              <p className="loading" role="status">{t('app.planLaden')}</p>
            ) : readOnly ? (
              <ReadOnlyPanel onClose={closeReadOnly} ownPlanKept={!autosaveBlocked} />
            ) : license.kind === 'organisatie' && license.starting ? (
              <p className="loading" role="status">{t('app.planLaden')}</p>
            ) : licenseReadOnly ? (
              <LicenseReadOnlyPanel text={licenseReadOnlyText(license)} />
            ) : mode === 'overview' ? (
              <OverviewView onLoadExample={startExample} />
            ) : (
              <StepView steps={steps} current={currentStep} onGo={setStep} onPrint={print} onExportPng={exportPng} onSaveFile={() => saveFile()} />
            )}
            <footer className="legal">
              <Button variant="link-muted" inline onClick={() => setInfo('privacy')}>{t('app.privacy')}</Button>
              <span aria-hidden>·</span>
              <Button variant="link-muted" inline onClick={() => setInfo('cookies')}>{t('app.cookies')}</Button>
              <span aria-hidden>·</span>
              <Button variant="link-muted" inline onClick={() => setInfo('over')}>{t('app.over')}</Button>
              <span className="legal-note">{shared ? textSharedLegalNote() : t('app.plansBlijftOpToestel')}</span>
            </footer>
          </section>

          {/*
            * Verborgen blijft het blad wel opgebouwd, buiten beeld: afdrukken, PNG, SVG en PDF maken hun beeld uit
            * deze DOM. Daarom geen display:none (dan meet de mindmap niets), maar inert en aria-hidden, zodat het
            * blad dan ook niet in de tabvolgorde of bij een schermlezer zit.
            */}
          <section
            className="preview-pane"
            ref={previewPaneRef}
            aria-label={t('app.afdrukvoorbeeld')}
            inert={pane !== 'blad'}
            aria-hidden={pane !== 'blad' || undefined}
          >
            {/* Boven de paginakeuze (spec §7). Het papierformaat volgt een wissel niet (WCAG 3.2.2). */}
            {/* Eén werkbalk voor het voorbeeld: links de weergave, rechts het blad. In de DOM blijft de weergave vóór de paginakeuze (spec §7). */}
            <div className="preview-toolbar">
            <ViewSwitcher views={VIEWS} value={shownView} onChange={chooseView} />
            <div className="preview-bar">
              <span className="preview-label">{t('app.afdruk')}</span>
              <label className="select">
                <span className="sr-only">{t('app.papierformaat')}</span>
                <select value={pageSize} onChange={(e) => setPage(e.target.value as PageSize, orientation)}>
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                </select>
              </label>
              <label className="select">
                <span className="sr-only">{t('app.orientatie')}</span>
                <select value={orientation} onChange={(e) => setPage(pageSize, e.target.value as PageOrientation)}>
                  <option value="landscape">{t('app.liggend')}</option>
                  <option value="portrait">{t('app.staand')}</option>
                </select>
              </label>
              {shownView === 'kaarten' && (
                <Checkbox label={t('weergaven.kaarten.perBlad')} checked={kaartPerBlad} onChange={(e) => setKaartPerBlad(e.target.checked)} />
              )}
            </div>
            </div>
            {ShownView ? (
              <ShownView plan={plan} pageSize={pageSize} orientation={orientation} kaartPerBlad={kaartPerBlad} />
            ) : (
              <>
                <PlanPreview
                  ref={previewRef}
                  plan={plan}
                  pageSize={pageSize}
                  orientation={orientation}
                  onSelect={selectFromPreview}
                  activeId={mode === 'steps' && activeStep?.kind === 'domain' ? activeStep.id : null}
                  readOnly={readOnly || licenseReadOnly || loading}
                  onMove={store.setPosition}
                  onArrange={store.clearAllPositions}
                  onEdit={update}
                />
                {/* Ingeklapt: de uitleg is er voor wie ze zoekt, maar vult het scherm niet. */}
                <details className="preview-hint muted small">
                  <summary>{t('app.hoeWerktHet')}</summary>
                  <p>{phone ? t('app.klikOpEenKaartOmTelefoon') : t('app.klikOpEenKaartOm')}</p>
                </details>
              </>
            )}
          </section>
          {/* In de flow van de werkruimte, naast het plan: nooit een laag erover (WCAG 2.4.11, 1.4.10). */}
          {commentsOpen && !loading && (
            <CommentsPanel
              plan={store.documentPlan}
              comments={store.comments}
              history={store.fileHistory}
              author={store.author}
              readOnly={readOnly || licenseReadOnly}
              shared={shared}
              returnFocusRef={commentsButtonRef}
              onAuthor={store.setAuthor}
              onAdd={store.addComment}
              onResolve={store.resolveComment}
              onDelete={store.deleteComment}
              onClose={() => setCommentsOpen(false)}
            />
          )}
        </main>
        )}

        <p className="sr-only" role="status">{themeStatus}</p>

        <InfoDialog
          tab={info}
          onTab={setInfo}
          onClose={() => setInfo(null)}
          onWipe={shared ? logout : wipe}
          shared={shared ? { idleMinutes: Math.round(device.policy.idleTimeoutMs / 60_000) } : null}
        />
        {passkeyOpen && !shared && (
          <PasskeySettings
            actions={passkeyActions}
            onBackup={() => {
              setPasskeyOpen(false)
              saveFile()
            }}
            onChanged={(on) => notify(on ? textPasskeyEnabledNotice() : textPasskeyDisabledNotice())}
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
            shared={shared}
          />
        )}
      </div>
      {showPresentatie && <Presentatie plan={plan} onClose={() => setPresenting(false)} />}
      <IdleWarning msLeft={idle.warningMsLeft} onContinue={idle.extend} />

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
      <h2 id="read-only-title">{t('app.alleenLezen')}</h2>
      <p>{textReadOnly()}</p>
      {ownPlanKept && <p>{t('app.jeEigenPlanOpDit')}</p>}
      <Button onClick={onClose}>
        {t('app.terugNaarMijnPlan')}</Button>
    </div>
  )
}

/**
 * Licentie in alleen-lezen (#19, B-15): het plan als tekst, zonder editors. Waarom geen
 * uitgeschakelde editors: een veld dat bewerkbaar oogt maar niets doet, misleidt, ook met een
 * schermlezer. Openen, afdrukken en exporteren staan in het menu en blijven werken.
 */
function LicenseReadOnlyPanel({ text }: { text: string | null }) {
  return (
    <>
      <div className="read-only" role="region" aria-labelledby="license-read-only-title">
        <h2 id="license-read-only-title">{t('app.alleenLezen')}</h2>
        {text && <p>{text}</p>}
      </div>
      <div className="doc">
        <ReadOnlyList />
      </div>
    </>
  )
}

export default App

/*
 * Het skelet van Signaleringsplan (#177): een nieuw plan, openen en bewaren, lokaal en als
 * bestand, met de toestelsleutel, een optionele passkey en een wachtwoordzin.
 *
 * Het plan wordt bewerkt in PlanEditor (#180); de weergaven komen later. Boven de editor staan de
 * voornaam uit de kop als titel en het aantal fasen. Alle inhoud staat als React-tekst, nooit
 * als HTML (spec §10 punt 1). Alle teksten komen uit nl-BE.json (B-07); de schermen voor
 * ontgrendelen, wachtwoordzin en passkey komen uit @binnenzak/ui.
 *
 * #178: zonder open plan het startscherm (met "Verder", het voorbeeld en de recente lijst),
 * ongedaan maken en opnieuw, opmerkingen en geschiedenis, de back-upherinnering (B-03) en het
 * diagnoserapport zonder inhoud (B-16). `document.title` blijft altijd "Signaleringsplan ·
 * binnenzak" (spec §5.1): niets in deze module zet hem.
 *
 * #188, modus `shared` (ADR-0007 punt 3, B-01, B-46): inactiviteit wist dit tabblad na een
 * waarschuwing, "Afmelden en wissen" wist alles en ook de andere tabbladen, en elke download vraagt
 * eerst de waarschuwing van spec §5.4. Het technische overzicht (InfoDialog) toont alle opslag.
 * #187: de licentie (spec licentietoken §5.2, B-15). In `readonly` geen bewerken, geen nieuw plan
 * en geen voorbeeld; openen, afdrukken, poster, PDF, Word, presentatie en "Bewaren als bestand"
 * blijven in elke state. Zonder aanmelding (#21) is het altijd `gratis` (B-10).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  NO_STORAGE,
  browserWebAuthn,
  getLocalStorage,
  logErrorCode,
  prfSupport,
  recentErrors,
  visibleComments,
  type DevicePolicy,
  type LastPlan,
  type SessionChannel,
  type SessionEndReason,
} from '@binnenzak/core'
import { safeErrorCode, type AppKeyring, type FileConnector, type LocalStore } from '@binnenzak/connectors'
import {
  AppHeader,
  AppHeaderFill,
  Button,
  announceWiped,
  CommentsPanelView,
  NoticeProvider,
  NoticeSlot,
  PassphraseDialogView,
  PasskeySettingsView,
  ConfirmDialog,
  IdleWarning,
  StorageBadge,
  UnlockScreenView,
  useIdleWipe,
  useNotice,
  useSessionEndedBroadcast,
  type PassphraseRequest,
  type StorageBadgeState,
} from '@binnenzak/ui'
import { t } from './i18n'
import { cryptoErrorText, errorCodeOf, errorText, formatErrorText, type FileOp } from './format/errorText'
import { createFiles, getKeyring, PASSKEY_OFF_FLAG, storeFor, takePasskeyOffNotice } from './storage'
import { endSession, useDeviceSession, wipeEverything } from './deviceMode'
import { InfoDialog } from './components/InfoDialog'
import { Menubalk } from './components/Menubalk'
import { PlanEditor } from './edit/PlanEditor'
import { AfdrukPaneel } from './afdruk/AfdrukPaneel'
import { Presentatie } from './presentatie/Presentatie'
import { PdfPaneel } from './pdf/PdfPaneel'
import type { SignaleringsplanPayload } from './format/types'
import { ImportPaneel } from './import/ImportPaneel'
import { ImportFout, leesDocx, type ImportCode } from './import/docx'
import { maakVoorstel, type Voorstel } from './import/voorstel'
import { createPlanSession, usePlan, type OpenOutcome, type PlanDoc, type PlanLogOp, type PlanSession, type PlanSnapshot } from './usePlan'
import { commentsOf, historyOf, nodePlaces } from './collab'
import { StartScreen } from './components/StartScreen'
import { examplePlan } from './voorbeeld'
import { StartkeuzeDialog } from './components/StartkeuzeDialog'
import { startsjabloon, type Startkeuze } from './sjablonen'
import { useRecentPlans } from './recentPlans'
import { useBackupReminder } from './backupReminder'
import { appBuild, appVersion, buildDiagnose } from './diagnose'
import { isLicenseReadOnly, licenseNotice, licenseReadOnlyText, useAppLicense } from './license'
import { claimDownload, confirmDownload, type DownloadConfirmation } from './export/download'

/** Injecteerbaar voor tests; de app zelf stelt alles samen in storage.ts. */
export interface AppServices {
  store?: LocalStore
  files?: FileConnector
  /** Alleen in `personal`. In `shared` wordt hij nooit aangemaakt of gebruikt. */
  keyring?: AppKeyring
  /** IndexedDB voor de recente lijst (`binnenzak-recent`); standaard die van de browser. In `shared` nooit gebruikt. */
  indexedDB?: IDBFactory | null
  /** Herladen na het wissen; standaard `location.replace`. Injecteerbaar voor tests. */
  navigate?: (url: string) => void
  /** Het sessiekanaal tussen de tabbladen; standaard BroadcastChannel. Injecteerbaar voor tests. */
  openChannel?: () => SessionChannel | undefined
  /** Terugval als het wissen of herladen een fout gooit; standaard `location.reload`. Injecteerbaar voor tests. */
  reload?: () => void
}

/**
 * Wat main.tsx bij de start vond (#188): waarom de vorige pagina eindigde (`?sessie=`, alleen in
 * `shared`), en of de wis bij de start mislukte. Alleen vaste waarden, nooit inhoud.
 */
export interface SessionStart {
  endReason: SessionEndReason | null
  wipeIncomplete: boolean
}

/** Vaste context voor de log: nooit data (ADR-0001). De code is altijd `safeErrorCode`. */
const LOG_CONTEXT: Record<PlanLogOp | FileOp | 'ontgrendelen' | 'passkey' | 'diagnose' | 'importeren', string> = {
  starten: 'Starten mislukt',
  'lokaal-bewaren': 'Lokaal bewaren mislukt',
  'herkomst-lezen': 'Herkomst lezen mislukt',
  openen: 'Openen mislukt',
  bewaren: 'Bewaren als bestand mislukt',
  ontgrendelen: 'Ontgrendelen mislukt',
  passkey: 'Passkey mislukt',
  diagnose: 'Diagnose kopiëren mislukt',
  importeren: 'Importeren uit Word mislukt',
}
const logCode = (op: keyof typeof LOG_CONTEXT, code: string) => void logErrorCode(LOG_CONTEXT[op], code)

/** Elke importfout heeft een vaste tekst; nooit iets uit het bestand (ADR-0001, B-16). */
const importFoutTekst = (code: ImportCode | 'onbekend'): string =>
  ({
    teGroot: t('import.fout.teGroot'),
    versleuteld: t('import.fout.versleuteld'),
    beschadigd: t('import.fout.beschadigd'),
    leeg: t('import.fout.leeg'),
    onbekend: t('import.fout.onbekend'),
  })[code]

const newPlanTexts = () => ({
  fasen: [
    { naam: t('plan.faseGroen'), omschrijving: t('plan.omschrijvingGroen') },
    { naam: t('plan.faseOranje'), omschrijving: t('plan.omschrijvingOranje') },
    { naam: t('plan.faseRood'), omschrijving: t('plan.omschrijvingRood') },
  ],
})

export default function App({ policy, services = {}, start }: { policy: DevicePolicy; services?: AppServices; start?: SessionStart }) {
  return (
    <NoticeProvider regionLabel={t('app.meldingen')}>
      <PlanApp policy={policy} services={services} start={start} />
    </NoticeProvider>
  )
}

/** Vaste tekst per reden: het scherm belooft niet meer dan er gewist is (core, deviceSession.ts). */
const endText = (reason: SessionEndReason): string =>
  ({ afgemeld: t('sessie.afgemeld'), tabblad: t('sessie.tabblad'), gedeeld: t('sessie.gedeeld') })[reason]

type Gate = 'controleren' | 'vergrendeld' | 'open'

/**
 * Het eindscherm (#188): `bezig` tijdens wissen en herladen; `herladen-mislukt` als wissen of
 * herladen een fout gooide; `wissen-mislukt` als "Alles wissen" (personal) niet alles kon wissen.
 */
type Ending = null | 'bezig' | 'herladen-mislukt' | 'wissen-mislukt'

function PlanApp({ policy, services, start }: { policy: DevicePolicy; services: AppServices; start?: SessionStart }) {
  const shared = policy.mode !== 'personal'
  // Waarom lui en alleen in `personal`: in `shared` mag er nooit een sleutelring of IndexedDB zijn
  // (versleuteling.md §7 punt 12). storeFor maakt daar een geheugenopslag.
  const [keyring] = useState<AppKeyring | null>(() => (shared ? null : (services.keyring ?? getKeyring())))
  const [session] = useState<PlanSession>(() =>
    createPlanSession({
      store: services.store ?? storeFor(policy.mode, () => keyring!),
      files: services.files ?? createFiles(),
      log: (op, code) => logCode(op, code),
      newPlanTexts: newPlanTexts(),
      // Downloads mogen ook in `shared` (#188), maar pas na de waarschuwing van spec §5.4: een
      // bestand in de map Downloads blijft na afmelden staan en de app kan het niet wissen
      // (ADR-0007). De sessie dwingt die bevestiging zelf af (confirmDownloads), onder de UI.
      allowDownloads: true,
      confirmDownloads: shared,
    }),
  )
  const [gate, setGate] = useState<Gate>(keyring ? 'controleren' : 'open')
  /**
   * Het plan verdwijnt uit de DOM en uit React vóór er gewist en herladen wordt: PlanScreen wordt
   * afgebroken, en met hem de editor, de meldingen met inhoud en de geschiedenis. Waarom flushSync:
   * de pagina navigeert na het wissen weg; zonder flushSync kan het plan tot dan zichtbaar blijven
   * (of in de back/forward-cache belanden).
   */
  const [ending, setEnding] = useState<Ending>(null)
  const { navigate, openChannel } = services
  const reload = useCallback(() => {
    try {
      ;(services.reload ?? (() => window.location.reload()))()
    } catch {
      // Herladen kan geweigerd worden (bv. in een ingesloten venster): het scherm met de knop blijft.
    }
  }, [services.reload])
  /*
   * De live-regio voor het eindscherm staat altijd in de DOM, ook als ze leeg is. Waarom: een
   * live-regio die pas samen met haar tekst verschijnt, lezen veel schermlezers niet voor (WCAG
   * 4.1.3). Waarom de focus erheen: het element met de focus (een knop in een venster of het plan)
   * verdwijnt; zonder dit valt de focus op <body> en hoort een schermlezer niets (WCAG 2.4.3).
   */
  const endStatus = useRef<HTMLParagraphElement>(null)
  const startEnding = useCallback(() => {
    flushSync(() => setEnding('bezig'))
    endStatus.current?.focus()
  }, [])
  const end = useCallback(
    (reason: SessionEndReason, announce?: boolean) => {
      startEnding()
      endSession(reason, { announce, navigate, openChannel }).catch(() => {
        // Core vangt het wissen zelf op, maar niet een fout van `navigate` of `openChannel`. Waarom
        // dan toch herladen: het plan staat nog in het geheugen van deze pagina; pas een nieuwe pagina
        // is leeg, en die wist in `shared` bij de start opnieuw. Lukt ook dat niet, dan een vaste
        // melding met een knop, nooit een leeg scherm zonder uitweg.
        reload()
        setEnding('herladen-mislukt')
      })
    },
    [navigate, openChannel, reload, startEnding],
  )
  // Afmelden in een ander tabblad (ADR-0007 §3): dit tabblad wist zichzelf, zonder vraag. Waarom
  // zonder bevestiging: afmelden betekent dat de volgende gebruiker niets meer mag zien, ook hier.
  // Waarom `announce: false`: het bericht is al bij alle tabbladen; opnieuw uitzenden kaatst rond.
  // Activiteit gaat nooit over het kanaal (B-46).
  const endFromOtherTab = useCallback(() => end('afgemeld', false), [end])
  useSessionEndedBroadcast(shared && !ending, endFromOtherTab, openChannel)

  /**
   * "Alles wissen op dit toestel" in `personal` (shell.md §2.5). Eerst het lokale bewaren laten
   * aflopen en PlanScreen afbreken: anders kan een autosave tussen het wissen en het herladen de
   * database opnieuw aanmaken.
   * Mislukt de wis, dan komt PlanScreen niet terug: een half gewist toestel (bv. de sleutel weg en
   * het plan nog niet) mag de app niet verder gebruiken alsof er niets gebeurd is, en een nieuwe
   * mount zou de meldingen van de start opnieuw tonen. Eén vaste melding met "Opnieuw laden".
   */
  const wipeAll = useCallback(
    async (passkeys: string[] | null) => {
      if (!keyring) return
      await session.flush().catch(() => {})
      startEnding()
      let result
      try {
        result = await wipeEverything({ keyring, passkeys, navigate })
      } catch {
        // Een fout na het wissen (herladen): zelfde terugval als bij afmelden.
        reload()
        setEnding('herladen-mislukt')
        return
      }
      if (!result.ok) setEnding('wissen-mislukt')
    },
    [keyring, session, navigate, reload, startEnding],
  )

  useEffect(() => {
    if (!keyring || gate !== 'controleren') return
    let cancelled = false
    // Eerst kijken of de passkey nodig is: zolang de app vergrendeld is, leest of schrijft ze niets
    // (versleuteling.md §3.3). Elke andere fout volgt het gewone startpad, dat ze als melding toont.
    void keyring.isLocked().then((locked) => {
      if (!cancelled) setGate(locked ? 'vergrendeld' : 'open')
    })
    return () => {
      cancelled = true
    }
  }, [keyring, gate])

  const endingText = ending === 'bezig' ? t('sessie.bezig') : ending === 'herladen-mislukt' ? t('sessie.herladenMislukt') : ending === 'wissen-mislukt' ? t('info.allesWissenMislukt') : ''
  let screen
  if (ending) screen = null
  else if (gate === 'controleren') screen = <p role="status">{t('app.laden')}</p>
  else if (gate === 'vergrendeld' && keyring) {
    screen = (
      <UnlockScreenView
        texts={{
          title: t('versleuteling.unlockTitle'),
          intro: t('versleuteling.unlockIntro'),
          button: t('versleuteling.unlockButton'),
          busy: t('versleuteling.unlockBusy'),
          lost: t('versleuteling.unlockLost'),
          lostIntro: t('versleuteling.unlockLostIntro'),
          startOver: t('versleuteling.unlockStartOver'),
          startOverConfirm: t('versleuteling.unlockStartOverConfirm'),
          startOverFailed: t('versleuteling.unlockStartOverFailed'),
        }}
        errorText={cryptoErrorText}
        onErrorCode={(code) => logCode('ontgrendelen', code)}
        onUnlock={async () => {
          await keyring.unlock()
          setGate('open')
        }}
        onStartOver={() => {
          // "Opnieuw beginnen" wist alles van dit toestel: ook de licentietoken, en een latere
          // vernieuwing mag ze niet terugzetten (#187, ADR-0001). Zelfde event als "Alles wissen"
          // in Gezinsplan.
          announceWiped()
          return keyring.forgetEverything({ passkeyOffFlag: PASSKEY_OFF_FLAG })
        }}
      />
    )
  } else {
    screen = (
      <PlanScreen
        policy={policy}
        session={session}
        keyring={keyring}
        indexedDB={services.indexedDB}
        start={start}
        onEndSession={end}
        onWipeAll={wipeAll}
      />
    )
  }
  return (
    <>
      {screen}
      {/* Altijd in de DOM (zie endStatus). Buiten het eindscherm leeg en visueel verborgen. */}
      <p ref={endStatus} role="status" tabIndex={-1} className={ending ? undefined : 'sr-only'}>
        {endingText}
      </p>
      {ending && ending !== 'bezig' && (
        <button type="button" className="btn btn-ink" onClick={reload}>
          {t('sessie.opnieuwLaden')}
        </button>
      )}
    </>
  )
}

/**
 * `downloadConfirmation`: de gebruiker koos al "Toch downloaden" vóór de dialoog voor de
 * wachtwoordzin (#188). Geldt voor één bestand: de eerste bewaring verbruikt ze (claimDownload).
 */
type Dialog = null | { kind: 'zin'; request: PassphraseRequest; downloadConfirmation?: DownloadConfirmation } | { kind: 'passkey' }

/** Opties voor één bewaring als bestand. */
type SaveOpts = { plainConfirmed?: boolean; asNew?: boolean; confirmation?: DownloadConfirmation }

/**
 * De waarschuwing van spec §5.4 in `shared`, vóór een download:
 * - `bestand`: "Bewaren als bestand", met `klareKopie` als het plan uit een versleuteld bestand komt
 *   (één venster met beide teksten);
 * - `versleuteld`: vóór de dialoog voor de wachtwoordzin, zodat Annuleren geen PBKDF2 laat draaien.
 */
type DownloadAsk = { soort: 'bestand'; klareKopie: boolean; opts: SaveOpts } | { soort: 'versleuteld' }

interface PlanScreenProps {
  policy: DevicePolicy
  session: PlanSession
  keyring: AppKeyring | null
  indexedDB?: IDBFactory | null
  start?: SessionStart
  /** Alleen in `shared`: alles wissen en herladen (afmelden of inactiviteit). */
  onEndSession: (reason: SessionEndReason) => void
  /** Alleen in `personal`: alles van de origin wissen, met de passkeys van vóór de bevestiging. */
  onWipeAll: (passkeys: string[] | null) => Promise<void>
}

/** Typt de gebruiker in een veld of de itemeditor? Dan is Ctrl+Z van dat veld (tiptap heeft een eigen undo). */
const inEditableField = (el: Element | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

/** "14 december 2026 om 09:05" in de lokale tijd; een ongeldig tijdstip toont niets. */
function stamp(iso: string): string {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  return t('opmerkingen.wanneer', {
    datum: new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long' }).format(d),
    tijd: new Intl.DateTimeFormat('nl-BE', { timeStyle: 'short' }).format(d),
  })
}

function PlanScreen({ policy, session, keyring, indexedDB, start, onEndSession, onWipeAll }: PlanScreenProps) {
  const shared = policy.mode !== 'personal'
  const { notify, dismiss, close: closeNotice } = useNotice()
  // Licentie (#187, B-15): een aparte vlag naast `doc.readOnly`. Die laatste (een bestand uit een
  // nieuwere versie) zet ook "Bewaren als bestand" uit; deze niet, want exporteren moet altijd kunnen.
  const license = useAppLicense()
  const licenseReadOnly = isLicenseReadOnly(license)
  const snap = usePlan(session, { licenseReadOnly })
  const [started, setStarted] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [choosing, setChoosing] = useState(false)
  const [confirmChoice, setConfirmChoice] = useState<Startkeuze | null>(null)
  const [afdrukOpen, setAfdrukOpen] = useState(false)
  // Presentatiemodus (#183): alleen in het geheugen, nooit bewaard.
  const [presenting, setPresenting] = useState(false)
  const [pdfOpen, setPdfOpen] = useState(false)
  // Import uit Word (#193): het voorstel leeft alleen in het geheugen, tot bevestigen of annuleren.
  const [importVoorstel, setImportVoorstel] = useState<Voorstel | null>(null)
  const importInvoer = useRef<HTMLInputElement>(null)
  const importKnop = useRef<HTMLButtonElement>(null)
  // De knoppen van de menu's (#222): een knop in een dicht menu kan geen focus krijgen, dus terug naar zijn menuknop.
  const bestandKnop = useRef<HTMLButtonElement>(null)
  const bewerkenKnop = useRef<HTMLButtonElement>(null)
  const weergaveKnop = useRef<HTMLButtonElement>(null)
  const hulpKnop = useRef<HTMLButtonElement>(null)
  const menuKnoppen = { bestand: bestandKnop, bewerken: bewerkenKnop, weergave: weergaveKnop, hulp: hulpKnop }
  const focusKnop = (ref: { current: HTMLButtonElement | null }, menu: keyof typeof menuKnoppen) => {
    const el = ref.current
    if (el && !el.closest('.menu-paneel:not(.menu-open)')) el.focus()
    else menuKnoppen[menu].current?.focus()
  }
  /** Het plan dat laatst als bestand bewaard werd: wat daarna verandert, is "niet bewaard werk". */
  const [bewaardTeller, setBewaardTeller] = useState(0)
  const [fileSavedDoc, setFileSavedDoc] = useState<PlanSnapshot['doc']>(null)
  const leaving = useRef(false)
  // Waarom: 'Sluiten' en 'Plan van dit toestel openen' verdwijnen uit de DOM zodra ze hun werk
  // gedaan hebben. Zonder doel valt de focus op <body> en moet een toetsenbordgebruiker van boven
  // opnieuw beginnen (WCAG 2.4.3). We zetten de focus daarom op de kop die na de render verschijnt.
  const [focusHeading, setFocusHeading] = useState<null | 'leeg' | 'plan'>(null)
  const planTitel = useRef<HTMLHeadingElement>(null)
  // Het voorbeeld is geen werk van de gebruiker: geen vraag vóór het sluiten van het tabblad.
  const unsaved = snap.doc !== null && !snap.doc.example && snap.doc !== fileSavedDoc
  const escalating = useDeviceSession(policy, unsaved, leaving, license)
  /** Afmelden en inactiviteit: geen vraag van de browser vóór het wegnavigeren dat de app zelf start. */
  const stopSession = useCallback(
    (reason: SessionEndReason) => {
      leaving.current = true
      onEndSession(reason)
    },
    [onEndSession],
  )
  // Inactiviteit wist alleen dit tabblad (B-46): elk tabblad heeft zijn eigen timer, en activiteit of
  // "Ik werk verder" gaat niet naar de andere tabbladen. Waarom niet alle tabbladen: in een ander
  // tabblad kan iemand net aan het werk zijn. Dat tabblad wist zich na zijn eigen inactiviteit.
  const endIdle = useCallback(() => stopSession('tabblad'), [stopSession])
  const idle = useIdleWipe(shared, policy.idleTimeoutMs, endIdle)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const infoKnop = useRef<HTMLButtonElement>(null)
  const closeInfo = () => {
    setInfoOpen(false)
    // Het venster verdwijnt eerst; daarna terug naar de knop die het opende (WCAG 2.4.3).
    setTimeout(() => focusKnop(infoKnop, 'hulp'), 0)
  }
  /** "Alles wissen op dit toestel" (personal): de passkeys die met het wissen wegvallen, of null als onbekend. */
  const [wipeAsk, setWipeAsk] = useState<null | { passkeys: string[] | null }>(null)
  const [downloadAsk, setDownloadAsk] = useState<DownloadAsk | null>(null)
  const recent = useRecentPlans(shared, indexedDB)
  const [lastPlan, setLastPlan] = useState<LastPlan | null>(null)
  const [lastPlanGone, setLastPlanGone] = useState(false)
  /** Telt op als de recente lijst opnieuw gelezen moet worden (na sluiten of wissen). */
  const [recentTick, setRecentTick] = useState(0)
  const [panelOpen, setPanelOpen] = useState(false)
  /** Het rapport als het klembord weigerde: dan toont de app het om zelf te kopiëren. */
  const [diagnoseText, setDiagnoseText] = useState<string | null>(null)
  /** Het rapportveld na een mislukte kopieerpoging; daar gaat de focus naartoe (WCAG 2.4.3). */
  const diagnoseVeld = useRef<HTMLTextAreaElement>(null)
  const focusDiagnose = useRef(false)
  useEffect(() => {
    // Na de render waarin het veld verschijnt (of opnieuw gevuld wordt): de focus op het veld zelf,
    // niet op de melding. Het veld selecteert bij focus alles, dus Ctrl+C volstaat meteen.
    if (!focusDiagnose.current || diagnoseText === null) return
    focusDiagnose.current = false
    diagnoseVeld.current?.focus()
  })
  /** Mag deze browser in deze modus als bestand bewaren? Zie allowDownloads in createPlanSession. */
  const canSaveFile = session.canSaveToFile()

  // Eén licentiemelding (id `licentie`), alleen opnieuw als de tekst verandert: zo blijft een
  // gesloten melding dicht. Geen focus: ze verschijnt bij de start, niet na een handeling.
  const licenseMsg = licenseNotice(license)
  const licenseText = licenseMsg?.text ?? null
  const licenseTone = licenseMsg?.tone ?? null
  useEffect(() => {
    if (licenseText && licenseTone) notify({ id: 'licentie', tone: licenseTone, text: licenseText })
    else dismiss('licentie')
  }, [licenseText, licenseTone, notify, dismiss])

  const showError = useCallback(
    (error: unknown, op: FileOp | 'starten') => {
      // Alleen de code naar de log, alleen een vaste tekst op het scherm (ADR-0001, B-16).
      logCode(op, safeErrorCode(error))
      const text = errorText(error, op === 'starten' ? 'openen' : op)
      if (text) notify({ tone: 'error', text, focus: true })
    },
    [notify],
  )

  useEffect(() => {
    let cancelled = false
    if (takePasskeyOffNotice()) notify({ tone: 'info', text: t('app.gewistPasskeyUit') })
    session.start().then(
      () => !cancelled && setStarted(true),
      (error: unknown) => {
        if (cancelled) return
        setStarted(true)
        // Id 'lokaal': dezelfde melding die warnNotStoredLocally later vervangt, niet verdubbelt.
        if (snapLocalBlock(session) === 'onleesbaar') notify({ id: 'lokaal', tone: 'error', text: t('opslag.onleesbaar'), focus: true })
        else showError(error, 'starten')
      },
    )
    return () => {
      cancelled = true
    }
  }, [session, notify, showError])

  // #188: na het herladen door een einde van de sessie (alleen `shared`, main.tsx) het startscherm met
  // een vaste melding per reden, en een foutmelding als de wis bij de start niet volledig lukte.
  useEffect(() => {
    if (!start) return
    if (start.endReason) notify({ id: 'sessie', tone: 'info', text: endText(start.endReason) })
    if (start.wipeIncomplete) notify({ id: 'start-wis', tone: 'error', text: t('sessie.wisOnvolledig'), focus: true })
  }, [start, notify])

  // Lokaal bewaren mislukt of botst met een ander tabblad: zeggen, met een vaste tekst.
  useEffect(() => {
    if (snap.localBlock === 'conflict') notify({ id: 'lokaal', tone: 'error', text: t('opslag.conflict') })
    else if (snap.localBlock === 'mislukt') notify({ id: 'lokaal', tone: 'error', text: t('opslag.lokaalMislukt') })
  }, [snap.localBlock, notify])

  /**
   * Na een geslaagde lokale bewaring (of het openen van het bewaarde plan) een verwijzing in de
   * recente lijst: alleen het document-id en het tijdstip (B-30, ADR-0015). In `shared` doet de
   * lijst niets; het voorbeeld wordt nooit bewaard en krijgt dus nooit een storedId.
   */
  useEffect(() => {
    if (snap.storedId && !shared) recent.remember(snap.storedId)
  }, [snap.storedId, shared, recent])

  // "Verder met je laatste plan": alleen zonder open plan, en alleen in `personal` (findLastPlan).
  const hasDoc = snap.doc !== null
  useEffect(() => {
    if (!started || hasDoc) return
    let cancelled = false
    void recent.find((key) => session.peek(key)).then(
      (last) => !cancelled && setLastPlan(last),
      () => !cancelled && setLastPlan(null),
    )
    return () => {
      cancelled = true
    }
  }, [started, hasDoc, recent, session, recentTick])

  // Back-upherinnering (B-03): alleen lokaal en blijvend bewaard werk, dus niet in `shared`, niet
  // bij het voorbeeld en niet in alleen-lezen. Er staat alleen een tijdstip in localStorage.
  const backup = useBackupReminder({
    enabled: !shared && snap.doc !== null && !snap.doc.example && !snap.doc.readOnly,
    storage: shared ? NO_STORAGE : getLocalStorage(),
    storageKind: 'local',
    plan: snap.doc,
  })

  /** Een plan vervangen dat lokaal bewaard is, alleen na een bevestiging: anders is het weg. Het voorbeeld is geen eigen plan. */
  const wouldReplace = () => snap.local === 'bewaard' || !!(snap.doc && !snap.doc.example)
  const mayReplace = () => !wouldReplace() || window.confirm(t('app.vervangBevestiging'))

  /**
   * Een nieuw of geopend plan wordt na een conflict of een onleesbaar bewaard plan niet lokaal
   * bewaard (persist in usePlan.ts). Waarom telkens opnieuw zeggen: de eerste melding kan al
   * gesloten zijn, en anders denkt de gebruiker dat dit nieuwe plan veilig op het toestel staat.
   */
  const warnNotStoredLocally = () => {
    const block = session.snapshot().localBlock
    if (block === 'conflict') notify({ id: 'lokaal', tone: 'error', text: t('opslag.conflict'), focus: true })
    else if (block === 'onleesbaar') notify({ id: 'lokaal', tone: 'error', text: t('opslag.onleesbaar'), focus: true })
  }

  const opened = (o: OpenOutcome & { kind: 'geopend' }) => {
    // Net geopend en nog niet gewijzigd: dat staat al in een bestand, dus geen niet-bewaard werk
    // (anders vraagt `shared` onterecht een bevestiging vóór het sluiten).
    setFileSavedDoc(o.doc)
    warnNotStoredLocally()
    if (o.doc.readOnly) notify({ tone: 'warning', text: t('app.alleenLezen') })
    if (o.templateHadPersonalData) notify({ tone: 'info', text: t('app.sjabloonPersoonsgegevens') })
    if (o.templateHadUnknownFields) notify({ tone: 'info', text: t('app.sjabloonOnbekend') })
    if (o.groot) notify({ tone: 'warning', text: formatErrorText('groot') })
  }

  // "Nieuw plan" vraagt eerst waarmee je begint: een leeg plan of een startsjabloon (#185).
  // Niet in licentie-readonly (#187): een nieuw plan vervangt het bewaarde, dat is bewerken.
  const newPlan = () => {
    if (!licenseReadOnly) setChoosing(true)
  }

  // Vervangt de keuze een bewaard plan, dan blijft de keuzedialoog open tot de bevestiging is gegeven:
  // bij Annuleren is de keuze niet verloren.
  const startPlan = (keuze: Startkeuze) => {
    if (wouldReplace()) setConfirmChoice(keuze)
    else beginPlan(keuze)
  }

  const beginPlan = (keuze: Startkeuze) => {
    setConfirmChoice(null)
    setChoosing(false)
    try {
      if (keuze === 'leeg') session.newPlan()
      else session.newPlanFromTemplate(startsjabloon(keuze))
    } catch (error) {
      // Een ongeldig sjabloon: alleen een vaste tekst, nooit inhoud (ADR-0001). De focus naar wat er nog staat.
      showError(error, 'openen')
      setFocusHeading(session.snapshot().doc ? 'plan' : 'leeg')
      return
    }
    warnNotStoredLocally()
    // Het nieuwe plan vervangt de weergave: de focus naar de plankop (WCAG 2.4.3).
    setFocusHeading('plan')
  }

  const open = () => {
    if (!mayReplace()) return
    // Geen await vóór openFile: de bestandskiezer vraagt een gebruikersgebaar (deze klik).
    session.openFile().then((o) => {
      if (o.kind === 'wachtwoordzin') setDialog({ kind: 'zin', request: { mode: 'open' } })
      else opened(o)
    }, (error: unknown) => showError(error, 'openen'))
  }

  const importLeesNr = useRef(0)
  const importKiezen = () => importInvoer.current?.click()

  const importGekozen = (file: File | undefined) => {
    if (!file) return
    notify({ id: 'import', tone: 'info', text: t('import.bezig') })
    // Alleen het laatst gekozen bestand telt: een oudere lezing of fout doet niets meer.
    const leesNr = ++importLeesNr.current
    const actueel = () => leesNr === importLeesNr.current
    leesDocx(file)
      .then((blokken) => {
        if (!actueel()) return
        const voorstel = maakVoorstel(blokken)
        dismiss('import')
        setImportVoorstel(voorstel)
      })
      .catch((error: unknown) => {
        if (!actueel()) return
        // Alleen een vaste code naar de log, alleen een vaste tekst op het scherm.
        const code = error instanceof ImportFout ? error.code : 'onbekend'
        logCode('importeren', code)
        notify({ id: 'import', tone: 'error', text: importFoutTekst(code), focus: true })
      })
  }

  const importAnnuleren = () => {
    setImportVoorstel(null)
    // De dialoog verdwijnt eerst; daarna terug naar de knop waarmee de import begon (WCAG 2.4.3).
    setTimeout(() => focusKnop(importKnop, 'bestand'), 0)
  }

  const importOvernemen = (plan: SignaleringsplanPayload) => {
    if (!mayReplace()) return
    session.openImport(plan)
    setImportVoorstel(null)
    setFocusHeading('plan')
    warnNotStoredLocally()
    notify({ id: 'import', tone: 'info', text: t('import.klaar') })
  }

  const saved = (native: boolean, encrypted: boolean, snapshotAt: number) => {
    setFileSavedDoc(session.snapshot().doc)
    setBewaardTeller((n) => n + 1)
    // Versleuteld of niet: er is een bestand, dus de termijn van de herinnering begint opnieuw.
    closeNotice('backup')
    backup.exported(snapshotAt)
    // Een eerdere foutmelding met 'Bewaar als nieuw bestand' is nu afgehandeld: via `close`, niet
    // `dismiss`, zodat de focus niet op <body> valt als ze in die melding stond (WCAG 2.4.3).
    closeNotice('bewaren')
    const text = encrypted
      ? native ? t('app.versleuteldBewaard') : t('app.versleuteldBewaardDownloads')
      : native ? t('app.bewaard') : t('app.bewaardDownloads')
    notify({ id: 'bewaard', tone: 'info', text })
  }

  const saveFile = (opts: SaveOpts = {}) => {
    if (!canSaveFile) return
    // Tijdstip van de momentopname: wijzigingen tijdens het bewaren zitten niet in het bestand.
    // eslint-disable-next-line react-hooks/purity -- draait in een klik-handler, niet tijdens het renderen (react-hooks 7.1 ziet dat niet)
    const snapshotAt = Date.now()
    // Geen await vóór saveToFile: de bestandskiezer, en in Safari de download, vragen een
    // gebruikersgebaar (deze klik, of de klik op "Toch downloaden").
    // De bevestiging wordt hier verbruikt (claimDownload): ze geldt voor precies deze ene bewaring.
    const { confirmation, ...rest } = opts
    session.saveToFile({ ...rest, downloadConfirmed: claimDownload(confirmation) }).then(
      (r) => {
        if (r.kind === 'bewaard') saved(r.native, false, snapshotAt)
        // Een download in `shared` (#188): eerst de waarschuwing, samen met de bevestiging van de
        // klare kopie in één venster als het plan uit een versleuteld bestand komt (spec §5.4).
        else if (r.download) setDownloadAsk({ soort: 'bestand', klareKopie: r.klareKopie, opts })
        // Uit een versleuteld bestand: eerst opnieuw versleuteld voorstellen (versleuteling.md §4.1).
        else setDialog({ kind: 'zin', request: { mode: 'export', reopened: true } })
      },
      (error: unknown) => {
        logCode('bewaren', safeErrorCode(error))
        const text = errorText(error, 'bewaren')
        if (!text) return
        // Bij een conflict, een verdwenen bestand of geweigerde toestemming: als nieuw bestand
        // bewaren, zodat er nooit iets stil overschreven wordt en de gebruiker niets verliest.
        const code = errorCodeOf(error)
        const offerNew = code === 'conflict' || code === 'weg' || code === 'geen-toestemming'
        notify({
          id: 'bewaren',
          tone: 'error',
          text,
          focus: true,
          // Zonder bevestiging: de keuze "Toch downloaden" wordt nooit onthouden (spec §5.4).
          ...(offerNew ? { action: { label: t('bestand.bewaarAlsNieuw'), onSelect: () => saveFile({ plainConfirmed: opts.plainConfirmed, asNew: true }) } } : {}),
        })
      },
    )
  }

  // De knop in de herinnering roept de nieuwste saveFile aan, zonder de melding bij elke render opnieuw te tonen.
  const saveFileRef = useRef(saveFile)
  useEffect(() => {
    saveFileRef.current = saveFile
  })
  const backupDue = backup.due
  useEffect(() => {
    if (!backupDue) {
      dismiss('backup')
      return
    }
    notify({ id: 'backup', tone: 'info', text: t('app.backupHerinnering'), action: { label: t('app.bewarenAlsBestand'), onSelect: () => saveFileRef.current() } })
  }, [backupDue, notify, dismiss])

  /** "Bewaren als versleuteld bestand": in `shared` zonder File System Access API eerst de waarschuwing. */
  const saveEncrypted = () => {
    if (session.asksDownloadConfirm()) setDownloadAsk({ soort: 'versleuteld' })
    else setDialog({ kind: 'zin', request: { mode: 'export' } })
  }

  const downloadAskConfirmed = () => {
    const ask = downloadAsk
    setDownloadAsk(null)
    if (!ask) return
    if (ask.soort === 'versleuteld') {
      setDialog({ kind: 'zin', request: { mode: 'export' }, downloadConfirmation: confirmDownload() })
      return
    }
    // Binnen deze klik: in Safari moet de download een gevolg zijn van een gebruikersgebaar.
    saveFile({ ...ask.opts, confirmation: confirmDownload(), plainConfirmed: ask.opts.plainConfirmed || ask.klareKopie })
  }

  /** "Alles wissen op dit toestel" (personal): eerst nagaan of er een passkey is, voor de juiste waarschuwing. */
  const askWipeAll = () => {
    if (!keyring) return
    void keyring.passkeysBeforeWipe().then((passkeys) => setWipeAsk({ passkeys }))
  }

  const openExample = () => {
    // Het voorbeeld is een plan om te bewerken: niet in licentie-readonly, zoals Gezinsplan (#187).
    if (licenseReadOnly) return
    session.openExample(examplePlan())
    setFocusHeading('plan')
  }

  const continueLast = () => {
    void session.start().then(
      (doc) => {
        if (doc) {
          setFocusHeading('plan')
          return
        }
        // Het plan staat niet meer op dit toestel: de verwijzing is weg, en dat zeggen we.
        setLastPlanGone(true)
        setLastPlan(null)
        setRecentTick((n) => n + 1)
      },
      (e: unknown) => showError(e, 'starten'),
    )
  }

  const clearList = () => {
    recent.clear().then(
      () => {
        setLastPlan(null)
        notify({ id: 'lijst', tone: 'info', text: t('start.lijstGewist') })
      },
      () => notify({ id: 'lijst', tone: 'error', text: t('start.lijstWissenMislukt') }),
    )
  }

  /**
   * Diagnoserapport zonder inhoud (B-16, spec §5.1): alleen naar het klembord, nooit naar een
   * server. Alleen vaste termen uit de allowlist van core; geen titel, geen naam, geen aantallen.
   */
  const copyDiagnose = async () => {
    const prf = keyring ? await prfSupport(browserWebAuthn()).catch(() => null) : null
    const report = buildDiagnose({
      version: appVersion(),
      build: appBuild(),
      userAgent: navigator.userAgent,
      connector: shared ? 'geheugen' : session.hasLinkedFile() ? 'indexeddb+bestand' : 'indexeddb',
      // Alleen de vaste termen van de state en de reden (allowlist in core), nooit claims (B-16).
      license: license.kind === 'gratis' ? { kind: 'gratis' } : { kind: 'organisatie', state: license.status.state, reason: license.status.reason },
      deviceMode: shared ? 'shared' : 'personal',
      prf,
      fileSystemAccess: session.fileSystemAccess(),
      errors: recentErrors(),
    })
    try {
      await navigator.clipboard.writeText(report)
      setDiagnoseText(null)
      notify({ id: 'diagnose', tone: 'info', text: t('app.diagnoseGekopieerd') })
    } catch {
      // Geen klembord (toestemming, oudere browser): het rapport tonen om zelf te kopiëren.
      logCode('diagnose', 'klembord-mislukt')
      focusDiagnose.current = true
      setDiagnoseText(report)
      // Zonder focus op de melding: die staat bovenaan, het veld onder de werkbalk. De focus gaat
      // naar het veld (effect hierboven); de melding blijft als statusmelding voorgelezen.
      notify({ id: 'diagnose', tone: 'error', text: t('app.diagnoseMislukt') })
    }
  }

  // Ongedaan maken en opnieuw doen met een statusmelding (WCAG 4.1.3): zonder melding merkt een
  // schermlezer niet wat er gebeurd is. Vaste tekst, nooit inhoud of de soort met een naam erin
  // (ADR-0001). Waarom twee wisselende id's: een melding met hetzelfde id en dezelfde tekst
  // verandert de DOM niet, dus een tweede keer ongedaan maken zou niet worden voorgelezen.
  const stepNotice = useRef<'stap-a' | 'stap-b'>('stap-a')
  const announceStep = useCallback(
    (text: string) => {
      const prev = stepNotice.current
      const next = prev === 'stap-a' ? 'stap-b' : 'stap-a'
      stepNotice.current = next
      dismiss(prev)
      notify({ id: next, tone: 'info', text })
    },
    [dismiss, notify],
  )
  const undo = useCallback(() => {
    if (!session.snapshot().canUndo) return
    session.undo()
    announceStep(t('app.ongedaanGemaakt'))
  }, [session, announceStep])
  const redo = useCallback(() => {
    if (!session.snapshot().canRedo) return
    session.redo()
    announceStep(t('app.opnieuwGedaan'))
  }, [session, announceStep])

  // Ctrl/Cmd+Z en Ctrl/Cmd+Shift+Z (of Ctrl+Y) buiten een invoerveld. Waarom niet in een veld of de
  // itemeditor: tiptap en de browser hebben daar een eigen undo; anders zou één toets twee stappen
  // terugzetten. Daar werken de knoppen "Ongedaan maken" en "Opnieuw".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || inEditableField(document.activeElement)) return
      if (document.querySelector('dialog[open]')) return
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault()
        redo()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [undo, redo])

  const close = () => {
    setPanelOpen(false)
    void session.close().then(() => {
      setFileSavedDoc(null)
      setLastPlanGone(false)
      setRecentTick((n) => n + 1)
      // De knop 'Sluiten' bestaat nu niet meer: focus naar de lege kop en een korte melding, zodat
      // ook een schermlezer weet wat er gebeurd is (WCAG 2.4.3, 3.2.2, 4.1.3). Vaste tekst, geen naam.
      setFocusHeading('leeg')
      notify({ id: 'gesloten', tone: 'info', text: t('app.gesloten') })
    })
  }

  // Een melding 'plan gesloten' klopt niet meer zodra er weer een plan open is.
  useEffect(() => {
    if (snap.doc) dismiss('gesloten')
  }, [snap.doc, dismiss])

  useEffect(() => {
    if (!focusHeading) return
    // De titel van het startscherm (StartScreenView, `#start-title`) of de kop van het plan.
    const target = focusHeading === 'leeg' ? document.getElementById('start-title') : planTitel.current
    if (!target) return
    setFocusHeading(null)
    target.focus()
  }, [focusHeading, snap.doc])

  if (escalating) return <p role="status">{t('app.escalatie')}</p>
  if (!started) return <p role="status">{t('app.laden')}</p>

  const doc = snap.doc
  const badge = badgeOf(snap, shared)
  // Alleen in `shared`: in `personal` is er niets af te melden (shell.md §4.4); daar wist "Alles wissen".
  const logoutButton = shared && (
    <button type="button" className="btn btn-plain" aria-haspopup="dialog" onClick={() => setLogoutOpen(true)}>{t('sessie.afmelden')}</button>
  )

  const passkeyButton = keyring && (
    <button type="button" className="btn btn-plain" onClick={() => setDialog({ kind: 'passkey' })}>{t('app.passkey')}</button>
  )
  const diagnoseButton = (
    <button type="button" className="btn btn-plain" aria-describedby="diagnose-uitleg" onClick={() => void copyDiagnose()}>
      {t('app.diagnoseKopieren')}
    </button>
  )
  // Eén zin bij de knop: wanneer je hem gebruikt en dat er geen inhoud in zit. Zichtbaar, niet alleen
  // voor schermlezers: ook wie ziet moet weten dat dit veilig te delen is. Buiten de knoppengroep.
  const diagnoseUitleg = <p id="diagnose-uitleg" className="field-hint diagnose-uitleg">{t('app.diagnoseUitleg')}</p>
  const diagnoseField = diagnoseText !== null && (
    <div className="diagnose-veld">
      <label className="field">
        <span className="field-label">{t('app.diagnoseVeld')}</span>
        {/* Alleen-lezen en zonder inhoud van het plan: alleen de vaste velden van buildDiagnose. */}
        <textarea ref={diagnoseVeld} readOnly rows={8} value={diagnoseText} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button type="button" className="btn btn-plain" onClick={() => setDiagnoseText(null)}>{t('app.diagnoseVerbergen')}</button>
    </div>
  )

  const infoButton = (
    <button ref={infoKnop} type="button" className="btn btn-plain" aria-haspopup="dialog" onClick={() => setInfoOpen(true)}>{t('info.openen')}</button>
  )
  const importKnopEl = (
    <button ref={importKnop} type="button" className="btn btn-plain menu-item" onClick={importKiezen}>{t('import.knop')}</button>
  )
  const dialogs = (
    <>
      {/* Het bestand wordt gelezen in de browser: nergens een upload, geen bestandsnaam op het scherm. */}
      <input
        ref={importInvoer}
        type="file"
        hidden
        tabIndex={-1}
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          // Leeg maken, zodat hetzelfde bestand opnieuw gekozen kan worden.
          e.currentTarget.value = ''
          importGekozen(file)
        }}
      />
      {importVoorstel && <ImportPaneel voorstel={importVoorstel} onOvernemen={importOvernemen} onAnnuleren={importAnnuleren} />}
      {choosing && <StartkeuzeDialog onChoose={startPlan} onCancel={() => setChoosing(false)} />}
      <ConfirmDialog
        open={confirmChoice !== null}
        texts={{
          title: t('app.vervangTitel'),
          description: t('app.vervangBevestiging'),
          confirm: t('app.vervangDoorgaan'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setConfirmChoice(null)}
        onConfirm={() => confirmChoice && beginPlan(confirmChoice)}
      />
      {dialog?.kind === 'zin' && (
        <PassphraseDialogView
          texts={{
            exportTitle: t('versleuteling.passphraseExportTitle'),
            openTitle: t('versleuteling.passphraseOpenTitle'),
            reopened: t('versleuteling.passphraseReopened'),
            exportIntro: t('versleuteling.passphraseExportIntro'),
            openIntro: t('versleuteling.passphraseOpenIntro'),
            noRecovery: t('versleuteling.passphraseNoRecovery'),
            label: t('versleuteling.passphraseLabel'),
            repeatLabel: t('versleuteling.passphraseRepeatLabel'),
            hint: t('versleuteling.passphraseHint'),
            show: t('versleuteling.passphraseShow'),
            encrypting: t('versleuteling.passphraseEncrypting'),
            opening: t('versleuteling.passphraseOpening'),
            ready: t('versleuteling.passphraseReady'),
            save: t('versleuteling.passphraseSave'),
            encrypt: t('versleuteling.passphraseEncrypt'),
            open: t('versleuteling.passphraseOpen'),
            savePlain: t('versleuteling.passphraseSavePlain'),
            cancel: t('versleuteling.passphraseCancel'),
          }}
          errorText={cryptoErrorText}
          request={dialog.request}
          shared={shared}
          onEncrypt={(zin) => session.encryptForFile(zin)}
          onSave={(text) => {
            // Binnen de klik op "Bestand bewaren": de bestandskiezer vraagt een gebruikersgebaar.
            const snapshotAt = Date.now()
            // Waarom claimDownload: de bevestiging blijft op de state van deze dialoog staan. Een
            // tweede aanroep krijgt `false`, dus één keer "Toch downloaden" geeft één download (spec §5.4).
            session.writeEncryptedFile(text, { downloadConfirmed: claimDownload(dialog.downloadConfirmation) }).then(
              // `bevestiging-nodig` kan hier alleen als de UI de waarschuwing oversloeg: dan geen bestand.
              (r) => r.kind === 'bewaard' && saved(r.native, true, snapshotAt),
              (e: unknown) => showError(e, 'bewaren'),
            )
          }}
          onSavePlain={() => {
            // Bewust onversleuteld, na dezelfde bevestiging als in Gezinsplan (versleuteling.md §4.1).
            if (!window.confirm(t('versleuteling.passphraseSavePlainConfirm'))) return
            setDialog(null)
            saveFile({ plainConfirmed: true })
          }}
          onOpen={async (zin) => opened(await session.openWithPassphrase(zin))}
          onFail={(error) => {
            setDialog(null)
            session.cancelPassphrase()
            showError(error, dialog.request.mode === 'open' ? 'openen' : 'bewaren')
          }}
          onClose={() => {
            setDialog(null)
            if (session.snapshot().awaitingPassphrase) session.cancelPassphrase()
          }}
        />
      )}

      <ConfirmDialog
        open={downloadAsk !== null}
        texts={{
          title: t('download.sharedTitel'),
          // Eén venster (spec §5.4): eerst de tekst van de klare kopie als die nodig is, dan de vaste
          // waarschuwing over Downloads.
          description: [downloadAsk?.soort === 'bestand' && downloadAsk.klareKopie && t('versleuteling.passphraseSavePlainConfirm'), t('download.sharedTekst')]
            .filter(Boolean)
            .join(' '),
          confirm: t('download.tochDownloaden'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setDownloadAsk(null)}
        onConfirm={downloadAskConfirmed}
      />
      <ConfirmDialog
        open={logoutOpen}
        texts={{
          title: t('sessie.afmelden'),
          description: unsaved ? t('sessie.afmeldenBevestigNietBewaard') : t('sessie.afmeldenBevestig'),
          confirm: t('sessie.afmelden'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLogoutOpen(false)
          setInfoOpen(false)
          stopSession('afgemeld')
        }}
      />
      <ConfirmDialog
        open={wipeAsk !== null}
        texts={{
          title: t('info.allesWissen'),
          // Liever te veel waarschuwen: onbekend (null) telt als "er is een passkey" (versleuteling.md §11 punt 13).
          description: wipeAsk && (wipeAsk.passkeys === null || wipeAsk.passkeys.length > 0) ? t('info.allesWissenMetPasskey') : t('info.allesWissenBevestig'),
          confirm: t('info.allesWissen'),
          cancel: t('editor.annuleren'),
        }}
        onCancel={() => setWipeAsk(null)}
        onConfirm={() => {
          const passkeys = wipeAsk?.passkeys ?? null
          setWipeAsk(null)
          setInfoOpen(false)
          void onWipeAll(passkeys)
        }}
      />
      {/* Alleen in de DOM zolang het open is, zoals ConfirmDialog: geen verborgen dialoog in de pagina. */}
      {infoOpen && (
        <InfoDialog
          open
          shared={shared}
          idleMinutes={Math.round(policy.idleTimeoutMs / 60_000)}
          onClose={closeInfo}
          onLogout={() => setLogoutOpen(true)}
          onWipeAll={askWipeAll}
        />
      )}
      {shared && (
        <IdleWarning
          msLeft={idle.warningMsLeft}
          onContinue={idle.extend}
          texts={{ title: t('idle.titel'), warning: t('idle.waarschuwing'), continue: t('idle.verder') }}
        />
      )}
      {dialog?.kind === 'passkey' && keyring && (
        <PasskeySettingsView
          texts={{
            title: t('versleuteling.passkeyTitle'),
            explain: t('versleuteling.passkeyExplain'),
            on: t('versleuteling.passkeyOn'),
            disabledNote: t('versleuteling.passkeyDisabledNote'),
            orphan: t('versleuteling.passkeyOrphan'),
            noRecovery: t('versleuteling.passkeyNoRecovery'),
            twice: t('versleuteling.passkeyTwice'),
            confirmAgainIntro: t('versleuteling.passkeyConfirmAgainIntro'),
            busy: t('versleuteling.passkeyBusy'),
            backup: t('versleuteling.passkeyBackup'),
            enable: t('versleuteling.passkeyEnable'),
            confirmAgain: t('versleuteling.passkeyConfirmAgain'),
            disable: t('versleuteling.passkeyDisable'),
            disableConfirm: t('versleuteling.passkeyDisableConfirm'),
            close: t('versleuteling.passkeyClose'),
          }}
          errorText={cryptoErrorText}
          onErrorCode={(code) => logCode('passkey', code)}
          actions={{
            isOn: () => keyring.passkeyIsOn(),
            canUse: () => keyring.canUsePasskey(),
            register: () => keyring.registerForUnlock(),
            confirm: (reg) => keyring.confirmPasskey(reg),
            turnOn: (reg) => keyring.turnOnPasskey(reg),
            turnOff: () => keyring.turnOffPasskey(),
          }}
          onBackup={() => {
            setDialog(null)
            if (snap.doc && canSaveFile) saveFile()
          }}
          onChanged={(on) => notify({ tone: 'info', text: on ? t('app.passkeyAan') : t('app.passkeyUit') })}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )

  const hulpInhoud = (
    <>
      {passkeyButton}
      {diagnoseButton}
      {diagnoseUitleg}
      {infoButton}
    </>
  )
  // Het startscherm heeft dezelfde menubalk, maar kleiner: alleen wat er zonder plan te doen valt.
  const startHeader = (
    <AppHeader name={t('app.titel')}>
      <Menubalk
        label={t('menu.label')}
        knopRefs={{ bestand: bestandKnop, hulp: hulpKnop }}
        menus={[
          {
            id: 'bestand',
            label: t('menu.bestand'),
            inhoud: (
              <>
                {!licenseReadOnly && <button type="button" className="btn btn-plain menu-item" onClick={newPlan}>{t('app.nieuwPlan')}</button>}
                <button type="button" className="btn btn-plain menu-item" onClick={open}>{t('app.openen')}</button>
                {importKnopEl}
              </>
            ),
          },
          { id: 'hulp', label: t('menu.hulp'), inhoud: hulpInhoud },
        ]}
      />
      <AppHeaderFill />
      {logoutButton}
      <StorageBadge
        place={shared ? t('opslag.tabblad') : t('opslag.toestel')}
        status={badge.status}
        state={badge.state}
        onClick={() => notify({ id: 'opslag-uitleg', tone: 'info', text: shared ? t('opslag.uitlegGedeeld') : t('opslag.uitleg') })}
      />
    </AppHeader>
  )

  if (!doc) {
    return (
      <div className="app">
        {startHeader}
        <NoticeSlot />
        <StartScreen
          shared={shared}
          canCreate={!licenseReadOnly}
          lastPlan={lastPlan}
          lastPlanGone={lastPlanGone}
          onNew={newPlan}
          onOpen={open}
          onExample={openExample}
          onContinue={continueLast}
          onClearList={clearList}
          onPrivacy={() => notify({ id: 'opslag-uitleg', tone: 'info', text: shared ? t('opslag.uitlegGedeeld') : t('opslag.uitleg') })}
        >
          {/* Rustig: alleen als er een plan van dit toestel of tabblad is, een stille link. Word-import, passkey en
              helpdesk staan in de menu's Bestand en Hulp bovenaan. */}
          {snap.local === 'bewaard' && !lastPlan && (
            <p className="start-stil">
              <button
                type="button"
                className="link-btn"
                onClick={() =>
                  void session.start().then(
                    () => setFocusHeading(session.snapshot().doc ? 'plan' : 'leeg'),
                    (e: unknown) => showError(e, 'starten'),
                  )
                }
              >
                {t('app.bewaardPlanOpenen')}
              </button>
            </p>
          )}
          {diagnoseField}
        </StartScreen>
        {dialogs}
      </div>
    )
  }

  // Twee vlaggen, bewust apart (spec licentietoken §5.2): `fileReadOnly` (nieuwere versie) zet ook
  // bewaren als bestand uit, `licenseReadOnly` alleen het bewerken.
  const fileReadOnly = doc.readOnly
  const editable = !fileReadOnly && !licenseReadOnly
  // Tijdens de start (de gecachete token wordt enkele ms geverifieerd) al niet bewerken, maar ook
  // nog geen paneel: anders flitst "geen geldige licentie" op bij wie wel een licentie heeft.
  const licenseStarting = license.kind === 'organisatie' && license.starting === true
  const comments = visibleComments(commentsOf(doc.meta))
  // De functies die eerst als rij knoppen boven het plan stonden, in menu's (#222, B-70). Alles blijft bereikbaar.
  const docHeader = (
    <AppHeader name={t('app.titel')}>
      <Menubalk
        label={t('menu.label')}
        knopRefs={{ bestand: bestandKnop, bewerken: bewerkenKnop, weergave: weergaveKnop, hulp: hulpKnop }}
        menus={[
          {
            id: 'bestand',
            label: t('menu.bestand'),
            inhoud: (
              <>
                {!licenseReadOnly && <button type="button" className="btn btn-plain menu-item" onClick={newPlan}>{t('app.nieuwPlan')}</button>}
                <button type="button" className="btn btn-plain menu-item" onClick={open}>{t('app.openen')}</button>
                {importKnopEl}
                {/* Ook in licentie-readonly (B-15): "Bewaren als bestand" is exporteren. Niet bij een bestand uit een nieuwere versie. */}
                {!fileReadOnly && !doc.example && canSaveFile && (
                  <>
                    <button type="button" className="btn btn-plain menu-item" onClick={() => saveFile()}>{t('app.bewarenAlsBestand')}</button>
                    <button type="button" className="btn btn-plain menu-item" onClick={saveEncrypted}>{t('app.bewarenVersleuteld')}</button>
                  </>
                )}
                <button type="button" className="btn btn-plain menu-item" onClick={close}>{t('app.sluiten')}</button>
                {logoutButton}
              </>
            ),
          },
          {
            id: 'bewerken',
            label: t('menu.bewerken'),
            inhoud: (
              <>
                {editable && (
                  <>
                    {/* aria-disabled en niet disabled: na de laatste stap heeft de knop nog de focus, en een
                        disabled knop laat die op <body> vallen (WCAG 2.4.3, 2.4.7). undo/redo doen zelf niets
                        als er geen stap is. Het menu blijft open, anders valt de focus op een verborgen knop. */}
                    <button type="button" className="btn btn-plain menu-item" data-blijf-open aria-disabled={!snap.canUndo} onClick={undo}>{t('app.ongedaanMaken')}</button>
                    <button type="button" className="btn btn-plain menu-item" data-blijf-open aria-disabled={!snap.canRedo} onClick={redo}>{t('app.opnieuw')}</button>
                  </>
                )}
                <button type="button" className="btn btn-plain menu-item" aria-expanded={panelOpen} onClick={() => setPanelOpen((o) => !o)}>
                  {t('app.opmerkingen')}
                </button>
              </>
            ),
          },
          {
            id: 'weergave',
            label: t('menu.weergave'),
            inhoud: (
              <>
                <button type="button" className="btn btn-plain menu-item" onClick={() => setPresenting(true)}>{t('presentatie.start')}</button>
                <button type="button" className="btn btn-plain menu-item" aria-expanded={afdrukOpen} onClick={() => setAfdrukOpen((o) => !o)}>{t('app.afdrukken')}</button>
                <button type="button" className="btn btn-plain menu-item" aria-expanded={pdfOpen} onClick={() => setPdfOpen((o) => !o)}>{t('app.pdf')}</button>
              </>
            ),
          },
          {
            id: 'hulp',
            label: t('menu.hulp'),
            inhoud: hulpInhoud,
          },
        ]}
      />
      <AppHeaderFill />
      <span className="app-balk-acties">
        {editable && (
          <Button variant="plain" aria-disabled={!snap.canUndo} onClick={undo}>
            <span aria-hidden="true">↶ </span>{t('app.ongedaanMaken')}
          </Button>
        )}
        <Button variant="primary" onClick={() => setPresenting(true)}>{t('presentatie.start')}</Button>
      </span>
      {logoutButton}
      <StorageBadge
        place={shared ? t('opslag.tabblad') : t('opslag.toestel')}
        status={badge.status}
        state={badge.state}
        onClick={() => notify({ id: 'opslag-uitleg', tone: 'info', text: shared ? t('opslag.uitlegGedeeld') : t('opslag.uitleg') })}
      />
    </AppHeader>
  )
  return (
    <>
    {/* Tijdens de presentatie is de app eronder inert en onzichtbaar: geen Tab of virtuele cursor erin. */}
    <div className={presenting ? 'app app-presenteert' : 'app'} inert={presenting}>
      {docHeader}
      {/* Tijdens de presentatie staat de meldingenzone buiten de inerte app (bovenaan de pagina): een melding blijft zichtbaar en bereikbaar. */}
      {!presenting && <NoticeSlot />}
      <div className={panelOpen ? 'plan-werkvlak met-paneel' : 'plan-werkvlak'}>
        <main className="plan-main">
          {diagnoseField}
          {doc.example && (
            // Een vaste balk, geen melding die weggaat: het moet altijd duidelijk zijn dat dit verzonnen is.
            <p className="voorbeeld-balk" role="note">{t('voorbeeld.melding')}</p>
          )}
          {licenseReadOnly && !licenseStarting && <LicenseReadOnlyPanel text={licenseReadOnlyText(license)} />}
          {afdrukOpen && (
            <AfdrukPaneel
              plan={doc.plan}
              versleuteldeHerkomst={doc.encryptedOrigin}
              shared={shared}
              melding={(text) => notify({ tone: 'warning', text })}
              onSluiten={() => setAfdrukOpen(false)}
            />
          )}
          {pdfOpen && (
            <PdfPaneel
              plan={doc.plan}
              meta={doc.meta}
              versleuteldeHerkomst={doc.encryptedOrigin}
              shared={shared}
              melding={(tone, text) => notify({ id: 'pdf', tone, text })}
              onSluiten={() => setPdfOpen(false)}
            />
          )}
          <PlanEditor
            plan={doc.plan}
            readOnly={!editable}
            onChange={(plan, change) => session.update(plan, change)}
            shared={shared}
            bewaardTeller={bewaardTeller}
            titelRef={planTitel}
          />
        </main>
        {panelOpen && (
          <CommentsPanel
            doc={doc}
            comments={comments}
            author={snap.author}
            readOnly={!editable}
            shared={shared}
            returnFocusRef={bewerkenKnop}
            session={session}
            onClose={() => setPanelOpen(false)}
          />
        )}
      </div>
    </div>
    {/* Buiten de inerte div, anders is een dialoog tijdens de presentatie onbereikbaar. */}
    {dialogs}
    {presenting && <Presentatie plan={doc.plan} onClose={() => setPresenting(false)} />}
    </>
  )
}

/** Het paneel van @binnenzak/ui met de teksten van deze app en plaatsen zonder inhoud (collab.ts). */
function CommentsPanel({ doc, comments, author, readOnly, shared, returnFocusRef, session, onClose }: {
  doc: PlanDoc
  comments: ReturnType<typeof visibleComments>
  author: string | null
  /** Nieuwere versie of licentie-readonly: lezen mag, plaatsen, oplossen en verwijderen niet. */
  readOnly: boolean
  shared: boolean
  returnFocusRef: React.RefObject<HTMLButtonElement | null>
  session: PlanSession
  onClose: () => void
}) {
  const places = nodePlaces(doc.plan)
  const labels = new Map(places)
  return (
    <CommentsPanelView
      texts={{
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
        unnamed: t('opmerkingen.onderdeel'),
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
      }}
      targets={places}
      nodeLabel={(id) => labels.get(id)}
      stamp={stamp}
      comments={comments}
      history={historyOf(doc.meta)}
      author={author}
      readOnly={readOnly}
      shared={shared}
      returnFocusRef={returnFocusRef}
      onAuthor={(name) => session.setAuthor(name)}
      onAdd={(nodeId, text) => session.addComment(nodeId, text)}
      onResolve={(id, resolved) => session.resolveComment(id, resolved)}
      onDelete={(id) => session.deleteComment(id)}
      onClose={onClose}
    />
  )
}

/**
 * Licentie in alleen-lezen (#187, B-15): een vaste uitleg boven het plan, geen melding die
 * weggaat. Waarom een regio met een kop: wie met een schermlezer door de koppen springt, moet
 * horen waarom de velden uitgeschakeld zijn. Exporteren staat in de actiebalk en blijft werken.
 */
function LicenseReadOnlyPanel({ text }: { text: string | null }) {
  return (
    <div className="licentie-alleen-lezen" role="region" aria-labelledby="licentie-alleen-lezen-titel">
      <h2 id="licentie-alleen-lezen-titel">{t('licentie.paneelTitel')}</h2>
      {text && <p>{text}</p>}
    </div>
  )
}

const snapLocalBlock = (session: PlanSession) => session.snapshot().localBlock

function badgeOf(snap: PlanSnapshot, shared: boolean): { status: string; state: StorageBadgeState } {
  // Het voorbeeld wordt nooit bewaard: de badge mag niet "bewaard" zeggen terwijl het eigen plan op de achtergrond bewaard staat.
  if (snap.doc?.example) return { status: t('opslag.voorbeeld'), state: shared ? 'shared' : 'off' }
  if (snap.localBlock) return { status: snap.localBlock === 'mislukt' ? t('opslag.mislukt') : t('opslag.uit'), state: snap.localBlock === 'mislukt' ? 'error' : 'off' }
  if (shared) return { status: snap.local === 'bezig' ? t('opslag.bezig') : snap.local === 'bewaard' ? t('opslag.bewaard') : t('opslag.leeg'), state: 'shared' }
  if (snap.local === 'bezig') return { status: t('opslag.bezig'), state: 'pending' }
  return { status: snap.local === 'bewaard' ? t('opslag.bewaard') : t('opslag.leeg'), state: 'ok' }
}

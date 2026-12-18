/*
 * Het skelet van Signaleringsplan (#177): een nieuw plan, openen en bewaren, lokaal en als
 * bestand, met de toestelsleutel, een optionele passkey en een wachtwoordzin.
 *
 * Het plan wordt bewerkt in PlanEditor (#180); de weergaven komen later. Boven de editor staan de
 * voornaam uit de kop als titel en het aantal fasen. Alle inhoud staat als React-tekst, nooit
 * als HTML (spec §10 punt 1). Alle teksten komen uit nl-BE.json (B-07); de schermen voor
 * ontgrendelen, wachtwoordzin en passkey komen uit @binnenzak/ui.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { logErrorCode, type DevicePolicy } from '@binnenzak/core'
import { safeErrorCode, type AppKeyring, type FileConnector, type LocalStore } from '@binnenzak/connectors'
import {
  AppHeader,
  AppHeaderFill,
  NoticeProvider,
  NoticeSlot,
  PassphraseDialogView,
  PasskeySettingsView,
  StorageBadge,
  UnlockScreenView,
  useNotice,
  type PassphraseRequest,
  type StorageBadgeState,
} from '@binnenzak/ui'
import { t } from './i18n'
import { cryptoErrorText, errorCodeOf, errorText, formatErrorText, type FileOp } from './format/errorText'
import { createFiles, getKeyring, PASSKEY_OFF_FLAG, storeFor, takePasskeyOffNotice } from './storage'
import { useDeviceSession } from './deviceMode'
import { PlanEditor } from './edit/PlanEditor'
import { createPlanSession, usePlan, type OpenOutcome, type PlanLogOp, type PlanSession, type PlanSnapshot } from './usePlan'

/** Injecteerbaar voor tests; de app zelf stelt alles samen in storage.ts. */
export interface AppServices {
  store?: LocalStore
  files?: FileConnector
  /** Alleen in `personal`. In `shared` wordt hij nooit aangemaakt of gebruikt. */
  keyring?: AppKeyring
}

/** Vaste context voor de log: nooit data (ADR-0001). De code is altijd `safeErrorCode`. */
const LOG_CONTEXT: Record<PlanLogOp | FileOp | 'ontgrendelen' | 'passkey', string> = {
  starten: 'Starten mislukt',
  'lokaal-bewaren': 'Lokaal bewaren mislukt',
  'herkomst-lezen': 'Herkomst lezen mislukt',
  openen: 'Openen mislukt',
  bewaren: 'Bewaren als bestand mislukt',
  ontgrendelen: 'Ontgrendelen mislukt',
  passkey: 'Passkey mislukt',
}
const logCode = (op: keyof typeof LOG_CONTEXT, code: string) => void logErrorCode(LOG_CONTEXT[op], code)

const newPlanTexts = () => ({
  fasen: [
    { naam: t('plan.faseGroen'), omschrijving: t('plan.omschrijvingGroen') },
    { naam: t('plan.faseOranje'), omschrijving: t('plan.omschrijvingOranje') },
    { naam: t('plan.faseRood'), omschrijving: t('plan.omschrijvingRood') },
  ],
})

export default function App({ policy, services = {} }: { policy: DevicePolicy; services?: AppServices }) {
  return (
    <NoticeProvider regionLabel={t('app.meldingen')}>
      <PlanApp policy={policy} services={services} />
    </NoticeProvider>
  )
}

type Gate = 'controleren' | 'vergrendeld' | 'open'

function PlanApp({ policy, services }: { policy: DevicePolicy; services: AppServices }) {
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
      // Waarom geen downloads in `shared`: een bestand in de map Downloads blijft na afmelden staan
      // en de app kan het niet wissen (ADR-0007, spec §5.4). De waarschuwing die een download daar
      // toch toelaat, komt met #188; tot dan alleen de File System Access API (een gekozen bestand).
      allowDownloads: !shared,
    }),
  )
  const [gate, setGate] = useState<Gate>(keyring ? 'controleren' : 'open')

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

  if (gate === 'controleren') return <p role="status">{t('app.laden')}</p>
  if (gate === 'vergrendeld' && keyring) {
    return (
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
        onStartOver={() => keyring.forgetEverything({ passkeyOffFlag: PASSKEY_OFF_FLAG })}
      />
    )
  }
  return <PlanScreen policy={policy} session={session} keyring={keyring} />
}

type Dialog = null | { kind: 'zin'; request: PassphraseRequest } | { kind: 'passkey' }

function PlanScreen({ policy, session, keyring }: { policy: DevicePolicy; session: PlanSession; keyring: AppKeyring | null }) {
  const shared = policy.mode !== 'personal'
  const { notify, dismiss, close: closeNotice } = useNotice()
  const snap = usePlan(session)
  const [started, setStarted] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  /** Het plan dat laatst als bestand bewaard werd: wat daarna verandert, is "niet bewaard werk". */
  const [bewaardTeller, setBewaardTeller] = useState(0)
  const [fileSavedDoc, setFileSavedDoc] = useState<PlanSnapshot['doc']>(null)
  const leaving = useRef(false)
  // Waarom: 'Sluiten' en 'Plan van dit toestel openen' verdwijnen uit de DOM zodra ze hun werk
  // gedaan hebben. Zonder doel valt de focus op <body> en moet een toetsenbordgebruiker van boven
  // opnieuw beginnen (WCAG 2.4.3). We zetten de focus daarom op de kop die na de render verschijnt.
  const [focusHeading, setFocusHeading] = useState<null | 'leeg' | 'plan'>(null)
  const leegTitel = useRef<HTMLHeadingElement>(null)
  const planTitel = useRef<HTMLHeadingElement>(null)
  const escalating = useDeviceSession(policy, snap.doc !== null && snap.doc !== fileSavedDoc, leaving)
  /** Mag deze browser in deze modus als bestand bewaren? Zie allowDownloads in createPlanSession. */
  const canSaveFile = session.canSaveToFile()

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

  // Lokaal bewaren mislukt of botst met een ander tabblad: zeggen, met een vaste tekst.
  useEffect(() => {
    if (snap.localBlock === 'conflict') notify({ id: 'lokaal', tone: 'error', text: t('opslag.conflict') })
    else if (snap.localBlock === 'mislukt') notify({ id: 'lokaal', tone: 'error', text: t('opslag.lokaalMislukt') })
  }, [snap.localBlock, notify])

  /** Een plan vervangen dat lokaal bewaard is, alleen na een bevestiging: anders is het weg. */
  const mayReplace = () => !(snap.local === 'bewaard' || snap.doc) || window.confirm(t('app.vervangBevestiging'))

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

  const newPlan = () => {
    if (!mayReplace()) return
    session.newPlan()
    warnNotStoredLocally()
  }

  const open = () => {
    if (!mayReplace()) return
    // Geen await vóór openFile: de bestandskiezer vraagt een gebruikersgebaar (deze klik).
    session.openFile().then((o) => {
      if (o.kind === 'wachtwoordzin') setDialog({ kind: 'zin', request: { mode: 'open' } })
      else opened(o)
    }, (error: unknown) => showError(error, 'openen'))
  }

  const saved = (native: boolean, encrypted: boolean) => {
    setFileSavedDoc(session.snapshot().doc)
    setBewaardTeller((n) => n + 1)
    // Een eerdere foutmelding met 'Bewaar als nieuw bestand' is nu afgehandeld: via `close`, niet
    // `dismiss`, zodat de focus niet op <body> valt als ze in die melding stond (WCAG 2.4.3).
    closeNotice('bewaren')
    const text = encrypted
      ? native ? t('app.versleuteldBewaard') : t('app.versleuteldBewaardDownloads')
      : native ? t('app.bewaard') : t('app.bewaardDownloads')
    notify({ id: 'bewaard', tone: 'info', text })
  }

  const saveFile = (opts: { plainConfirmed?: boolean; asNew?: boolean } = {}) => {
    if (!canSaveFile) return
    // Geen await vóór saveToFile: de bestandskiezer vraagt een gebruikersgebaar.
    session.saveToFile(opts).then(
      (r) => {
        // Uit een versleuteld bestand: eerst opnieuw versleuteld voorstellen (versleuteling.md §4.1).
        if (r.kind === 'bevestiging-nodig') setDialog({ kind: 'zin', request: { mode: 'export', reopened: true } })
        else saved(r.native, false)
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
          ...(offerNew ? { action: { label: t('bestand.bewaarAlsNieuw'), onSelect: () => saveFile({ ...opts, asNew: true }) } } : {}),
        })
      },
    )
  }

  const close = () => {
    void session.close().then(() => {
      setFileSavedDoc(null)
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
    const target = focusHeading === 'leeg' ? leegTitel.current : planTitel.current
    if (!target) return
    setFocusHeading(null)
    target.focus()
  }, [focusHeading, snap.doc])

  if (escalating) return <p role="status">{t('app.escalatie')}</p>
  if (!started) return <p role="status">{t('app.laden')}</p>

  const doc = snap.doc
  const badge = badgeOf(snap, shared)

  return (
    <div className="app">
      <AppHeader name={t('app.titel')}>
        <AppHeaderFill />
        <StorageBadge
          place={shared ? t('opslag.tabblad') : t('opslag.toestel')}
          status={badge.status}
          state={badge.state}
          onClick={() => notify({ id: 'opslag-uitleg', tone: 'info', text: shared ? t('opslag.uitlegGedeeld') : t('opslag.uitleg') })}
        />
      </AppHeader>
      <NoticeSlot />
      <main className="plan-main">
        <div className="plan-acties" role="group" aria-label={t('app.acties')}>
          <button type="button" className="btn" onClick={newPlan}>{t('app.nieuwPlan')}</button>
          <button type="button" className="btn" onClick={open}>{t('app.openen')}</button>
          {!doc && snap.local === 'bewaard' && (
            <button
              type="button"
              className="btn"
              onClick={() =>
                void session.start().then(
                  () => setFocusHeading(session.snapshot().doc ? 'plan' : 'leeg'),
                  (e: unknown) => showError(e, 'starten'),
                )
              }
            >
              {t('app.bewaardPlanOpenen')}
            </button>
          )}
          {doc && !doc.readOnly && canSaveFile && (
            <>
              <button type="button" className="btn btn-ink" onClick={() => saveFile()}>{t('app.bewarenAlsBestand')}</button>
              <button type="button" className="btn" onClick={() => setDialog({ kind: 'zin', request: { mode: 'export' } })}>
                {t('app.bewarenVersleuteld')}
              </button>
            </>
          )}
          {doc && <button type="button" className="btn" onClick={close}>{t('app.sluiten')}</button>}
          {keyring && (
            <button type="button" className="btn btn-plain" onClick={() => setDialog({ kind: 'passkey' })}>{t('app.passkey')}</button>
          )}
        </div>
        {doc ? (
          <>
          <section className="plan-kop" aria-labelledby="plan-titel">
            {/* De voornaam als React-tekst, nooit als HTML (spec §10 punt 1); niet in document.title (§11.4). */}
            <h1 id="plan-titel" ref={planTitel} tabIndex={-1}>{doc.plan.kop.voornaam || t('app.naamloos')}</h1>
            <p>{t('app.fasen', { n: doc.plan.fasen.length })}</p>
          </section>
          <PlanEditor plan={doc.plan} readOnly={doc.readOnly} onChange={(plan) => session.update(plan)} shared={shared} bewaardTeller={bewaardTeller} />
          </>
        ) : (
          <section className="plan-leeg" aria-labelledby="leeg-titel">
            <h1 id="leeg-titel" ref={leegTitel} tabIndex={-1}>{t('app.geenPlanTitel')}</h1>
            <p>{shared ? t('opslag.uitlegGedeeld') : t('app.geenPlanUitleg')}</p>
          </section>
        )}
      </main>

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
            session.writeEncryptedFile(text).then((r) => saved(r.native, true), (e: unknown) => showError(e, 'bewaren'))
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
    </div>
  )
}

const snapLocalBlock = (session: PlanSession) => session.snapshot().localBlock

function badgeOf(snap: PlanSnapshot, shared: boolean): { status: string; state: StorageBadgeState } {
  if (snap.localBlock) return { status: snap.localBlock === 'mislukt' ? t('opslag.mislukt') : t('opslag.uit'), state: snap.localBlock === 'mislukt' ? 'error' : 'off' }
  if (shared) return { status: snap.local === 'bezig' ? t('opslag.bezig') : snap.local === 'bewaard' ? t('opslag.bewaard') : t('opslag.leeg'), state: 'shared' }
  if (snap.local === 'bezig') return { status: t('opslag.bezig'), state: 'pending' }
  return { status: snap.local === 'bewaard' ? t('opslag.bewaard') : t('opslag.leeg'), state: 'ok' }
}

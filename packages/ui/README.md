# @binnenzak/ui

Gedeeld design system van binnenzak (#14): tokens (licht en donker), het zelf gehoste lettertype
Atkinson Hyperlegible Next en de componenten `Button`, `AppIcon`, `AppHeader`, `NoticeBar`,
`StorageBadge`, `TextField` en `TierSummaryView` (staffeloverzicht voor de beheerder, #20).

- Importeer `@binnenzak/ui/styles.css` één keer in de app.
- Donker volgt `prefers-color-scheme`; `data-theme="light|dark"` op `<html>` forceert een thema.
- Het lettertype komt uit `@fontsource/atkinson-hyperlegible-next` (OFL-1.1) en wordt bij de build
  gebundeld: geen CDN, geen extern verzoek (ADR-0001).
- `fontEmbedCSS()` geeft het lettertype als data-URL voor de SVG-export (`html-to-image`).
- `tokens.test.ts` bewaakt dat elke tekstkleur in beide thema's minstens 4,5:1 haalt.
- Teksten komen van de app (props); het pakket bevat geen eigen i18n.

## Ontgrendelen, versleutelen en het gedeelde toestel (#172)

Verhuisd uit Gezinsplan. Hangt daarvoor af van `@binnenzak/core` (intern workspace-pakket).

- Schermen, met `texts` als props en een `errorText(code)` voor foutcodes: `UnlockScreenView`, `PassphraseDialogView`, `PasskeySettingsView` (met geïnjecteerde `PasskeyActions`), `IdleWarning`, `SessionEndedView` en `SharedDeviceBadgeView`. Een foutcode gaat naar `onErrorCode`, nooit de melding van een fout (ADR-0001).
- Hooks in `src/sessie/`: `useSessionEndedBroadcast`, `useSharedModeBroadcast`, `useLicenseSharedEscalation`, `useIdleWipe`, `useSharedLifecycle` en `useRecentPlans`. Wat er gewist wordt, geeft de app mee (`knownDatabases`).
- Geen netwerkcode: de privacy-guard (controle `netwerkcode`) en ESLint bewaken dat.

## Licentiekoppeling (#187)

Verhuisd uit Gezinsplan, zodat het Signaleringsplan dezelfde code gebruikt (B-61). Hangt daarvoor af van `@binnenzak/license` (intern workspace-pakket).

- `useOrganisationLicense`, `createAppLicenseSession`, `LicenseContext`, `useAppLicense`, `isLicenseReadOnly`, `licenseDeviceMode` en `toAppLicense`. De app geeft `app` (de naam in de claim `apps`) en `getLocalStorage` mee; de teksten van de melding en het alleen-lezenpaneel blijven in de app.
- Het enige verzoek is `fetchLicenseToken` van `@binnenzak/license` (POST zonder body, alleen `Authorization`). Deze module verwijst zelf niet naar `fetch`, zodat de controle `netwerkcode` blijft gelden.

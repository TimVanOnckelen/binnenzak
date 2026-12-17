// @binnenzak/core: gedeelde bouwstenen voor alle binnenzak-apps (architectuur §5).
// Voorlopig via een alias in tsconfig.app.json en vite.config.ts, tot #9 de monorepo opzet.
export * from './envelope'
export * from './migrate'
export * from './collaboration'
// Drieweg-bouwstenen voor het samenvoegen van de payload (#176, ADR-0006).
export * from './merge3'
// Toestelmodus `shared` (#13, ADR-0007, B-01).
export * from './devicePolicy'
export * from './idleTimer'
export * from './idleWatch'
// Het sessiekanaal tussen tabbladen, gedeeld door Gezinsplan en de shell (#106).
export * from './sessionChannel'
export * from './wipe'
// Opslag, sessievlaggen en het einde van een sessie, verhuisd uit Gezinsplan (#172).
export * from './storage'
export * from './sessionFlag'
export * from './deviceSession'
// De databases van alle apps op de origin, voor het wissen (reviewbevinding #172, ADR-0007).
export * from './originDatabases'
// Versleuteling (#12, ADR-0004, ADR-0012, spec docs/specs/versleuteling.md).
export { CryptoError, isCryptoError, requireSubtle, CRYPTO_ERROR_CODES, type CryptoErrorCode } from './crypto/errors'
export { fromBase64, toBase64, fromBase64Url, toBase64Url } from './crypto/base64'
export {
  FILE_ALG,
  FILE_KDF,
  PASSPHRASE_MAX,
  PASSPHRASE_MIN,
  PBKDF2_ITERATIONS,
  checkNewPassphrase,
  decryptEnvelope,
  encryptEnvelope,
  normalizePassphrase,
} from './crypto/fileCrypto'
export {
  RecordDecryptError,
  decryptRecord,
  encryptRecord,
  generateDataKey,
  isEncryptedRecord,
  recordAadForBackup,
  recordAadForDocument,
} from './crypto/recordCrypto'
export {
  KeyStoreError,
  createKeySource,
  createKeyStore,
  isKeyRecord,
  keyDatabaseName,
  loadDeviceKey,
  newDekId,
  type DataKeySource,
  type KeySource,
  type LoadedKey,
  type DeviceKeyRecord,
  type KeyRecord,
  type KeyStore,
  type PasskeyKeyRecord,
} from './crypto/keystore'
export {
  browserWebAuthn,
  deriveKek,
  disablePasskey,
  enablePasskey,
  evaluatePrf,
  forgetPasskeyCredentials,
  passkeyCredentialId,
  passkeyCredentialIds,
  passkeyEnabled,
  prfSupport,
  registerPasskey,
  unlockWithPasskey,
  unwrapDek,
  wrapNewDek,
  type Registration,
  type WebAuthnEnv,
} from './crypto/passkey'
// Recente verwijzingen voor het startscherm (#103, ADR-0015, B-30).
export * from './recent'
export * from './recentLast'
// Gedeelde instellingen en de overdracht shell → app (#106, shell.md §2.2, §2.3, §6).
export * from './settings'
export * from './handoff'
// Back-upherinnering (pure logica), diagnoserapport en overdracht, verhuisd uit Gezinsplan (#174).
export * from './backupReminder'
export * from './diagnose'
export * from './handoffConsumer'

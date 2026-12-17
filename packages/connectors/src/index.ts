// @binnenzak/connectors: de opslag-API (ADR-0002, architectuur §5.3). Apps kennen alleen
// StorageConnector; waar de data echt staat, beslist de connector.
// De contractsuite (src/contract.ts) zit bewust niet in de publieke export: alleen voor tests.
export * from './types'
export * from './errors'
export { createMemoryConnector, type MemoryData } from './memory'
export { createIndexedDbConnector, databaseName, type IndexedDbOptions } from './indexeddb'
export { createFileConnector, REVOKE_DELAY_MS, type FileConnector, type FileConnectorOptions, type FileWindow } from './file'
export {
  createEncryptedStore,
  DEK_ID_KEY,
  ENCRYPTED_FLAG,
  MAX_REENCRYPT_ATTEMPTS,
  UNENCRYPTED_REASON,
  type EncryptedLocalStore,
  type EncryptedStoreOptions,
} from './encrypted'
// Wat een app nodig heeft om haar opslag samen te stellen, verhuisd uit Gezinsplan (#172).
export { appDatabases } from './appStorage'
export { createAppKeyring, passkeyUserName, type AppKeyring, type AppKeyringLogOp, type AppKeyringOptions } from './appKeyring'
export { activeLink, classifyFileError, type FileErrorCode, type FileLink } from './fileLink'
export {
  CURRENT_KEY,
  ENCRYPTED_ORIGIN_KEY,
  createDocumentPersistence,
  safeErrorCode,
  type DocumentPersistence,
  type DocumentPersistenceLogOp,
  type DocumentPersistenceOptions,
  type SaveTarget,
} from './documentPersistence'

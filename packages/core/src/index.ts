// @binnenzak/core: gedeelde bouwstenen voor alle binnenzak-apps (architectuur §5).
// Voorlopig via een alias in tsconfig.app.json en vite.config.ts, tot #9 de monorepo opzet.
export * from './envelope'
export * from './migrate'
export * from './collaboration'
// Toestelmodus `shared` (#13, ADR-0007, B-01).
export * from './devicePolicy'
export * from './idleTimer'
export * from './wipe'
// Recente verwijzingen voor het startscherm (#103, ADR-0015, B-30).
export * from './recent'

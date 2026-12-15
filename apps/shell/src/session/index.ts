// De sessiemodule van de shell (shell.md §4.1). In #107 deel 3 alleen lezen; aanmelden en de
// licentie-API komen in deel 2, na #21.
export { appStatus, kopStatus, type AppStatus, type AppStatusInvoer, type KopStatus } from './appStatus'
export { GEEN_LICENTIE, leesLicentie, type LeesLicentieOpties, type ShellLicentie } from './licentie'

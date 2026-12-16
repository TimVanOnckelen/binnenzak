/*
 * Web Storage (localStorage, sessionStorage) zonder verrassingen (#172, verhuisd uit Gezinsplan).
 *
 * Gedeeld door elke app op de origin, zodat ze dezelfde regel volgen voor een geblokkeerde
 * opslag en voor de modus `shared` (ADR-0007): daar mag er niets blijvend op het toestel staan.
 */

/** Wat de apps van Web Storage gebruiken. Een echte `Storage` past, net als NO_STORAGE. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * Opslag die niets bewaart. Ook voor de modus `shared` (#13): geen migratie uit localStorage en
 * geen instellingen op het toestel.
 */
export const NO_STORAGE: StorageLike = { getItem: () => null, setItem: () => {}, removeItem: () => {} }

/**
 * localStorage, of NO_STORAGE als die niet bereikbaar is. Waarom geen fout: de toegang zelf kan
 * gooien (geblokkeerde cookies, onveilige context); dan is er niets te migreren of te bewaren, en
 * dat is veiliger dan een app die niet start.
 */
export function getLocalStorage(): StorageLike {
  try {
    return window.localStorage
  } catch {
    return NO_STORAGE
  }
}

/** sessionStorage van dit tabblad, of undefined als die niet bereikbaar is. */
export function getSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage ?? undefined
  } catch {
    return undefined
  }
}

/*
 * Gedeelde instellingen van binnenzak (#106, shell.md §2.2 en §6): thema, standaardopslag en de
 * keuze gratis of organisatie. Gelezen door de shell en door elke app.
 *
 * Privacy (ADR-0001, versleuteling.md §3.5): de waarden zijn vaste woorden uit een allowlist,
 * nooit inhoud of een naam. Daarom staan ze onversleuteld in localStorage (versleuteling.md §12).
 * Een waarde buiten de allowlist telt als "niet gezet" en wordt nooit gelogd: een kwaadwillig of
 * kapot script op de origin zou er anders tekst in kunnen zetten die in een log belandt.
 *
 * Gedeeld toestel (ADR-0007, B-01): `mode()` wordt bij elke oproep gelezen. In `shared` wordt
 * localStorage niet gelezen en niet geschreven: de waarde leeft alleen in het geheugen van de
 * pagina. Alles behalve exact `personal` telt als `shared` (fail-closed).
 *
 * Puur in de zin van dit pakket: de opslag wordt geïnjecteerd, er is geen DOM-afhankelijkheid.
 */
import type { DeviceMode } from './devicePolicy'

export const SETTING_KEYS = {
  thema: 'binnenzak_thema',
  opslag: 'binnenzak_opslag',
  gebruik: 'binnenzak_gebruik',
} as const

/** De toegelaten waarden per instelling (shell.md §2.2). */
export const SETTING_VALUES = {
  thema: ['licht', 'donker', 'systeem'],
  // `onedrive` en `sharepoint` bestaan pas met de connectors (#22, #23); de lezer kent ze al, zodat
  // een latere versie de keuze van een gebruiker niet als ongeldig weggooit.
  opslag: ['toestel', 'onedrive', 'sharepoint'],
  gebruik: ['gratis', 'organisatie'],
} as const

export type SettingName = keyof typeof SETTING_KEYS
export type SettingValue<K extends SettingName> = (typeof SETTING_VALUES)[K][number]
export type Thema = SettingValue<'thema'>
export type Opslag = SettingValue<'opslag'>
export type Gebruik = SettingValue<'gebruik'>

type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>

export interface SettingsStoreOptions {
  /** Per oproep gelezen. */
  mode: () => DeviceMode
  /**
   * Een getter, omdat `window.localStorage` zelf kan gooien (cookies uit). `undefined`: er is geen
   * blijvende opslag, alleen het geheugen.
   */
  storage?: () => SettingsStorage | undefined
}

export interface SettingsStore {
  /** De waarde, of null als ze niet gezet of ongeldig is. */
  get<K extends SettingName>(name: K): SettingValue<K> | null
  /** Gooit alleen bij een programmeerfout (onbekende naam of waarde), nooit door de opslag. */
  set<K extends SettingName>(name: K, value: SettingValue<K>): void
  /** Vergeet de waarden in het geheugen, bv. na "Alles wissen". Raakt de opslag niet. */
  reset(): void
}

function isName(name: unknown): name is SettingName {
  return typeof name === 'string' && Object.hasOwn(SETTING_KEYS, name)
}

function isValue<K extends SettingName>(name: K, value: unknown): value is SettingValue<K> {
  return typeof value === 'string' && (SETTING_VALUES[name] as readonly string[]).includes(value)
}

export function createSettingsStore(opts: SettingsStoreOptions): SettingsStore {
  if (typeof opts !== 'object' || opts === null || typeof opts.mode !== 'function') {
    // Zonder modusfunctie kunnen we `shared` niet uitsluiten.
    throw new TypeError('createSettingsStore: mode ontbreekt')
  }
  const memory = new Map<SettingName, string>()

  const isPersonal = () => {
    try {
      return opts.mode() === 'personal'
    } catch {
      return false
    }
  }
  const storage = (): SettingsStorage | undefined => {
    try {
      return opts.storage?.() ?? undefined
    } catch {
      return undefined
    }
  }

  return {
    get(name) {
      if (!isName(name)) return null
      if (isPersonal()) {
        const s = storage()
        if (s) {
          try {
            const raw = s.getItem(SETTING_KEYS[name])
            // Een geldige waarde uit de opslag wint; anders wat deze pagina zelf al koos (bv. omdat
            // het schrijven faalde). Een ongeldige waarde wordt bewust niet gelogd (§2.2 regel 2).
            if (isValue(name, raw)) return raw
          } catch {
            // Geblokkeerd: dan alleen het geheugen.
          }
        }
      }
      const m = memory.get(name)
      return isValue(name, m) ? m : null
    },

    set(name, value) {
      if (!isName(name) || !isValue(name, value)) throw new TypeError('createSettingsStore: ongeldige instelling')
      memory.set(name, value)
      if (!isPersonal()) return
      try {
        storage()?.setItem(SETTING_KEYS[name], value)
      } catch {
        // Quota of geblokkeerde opslag: de keuze geldt dan alleen voor deze pagina (shell.md §10.1).
      }
    },

    reset() {
      memory.clear()
    },
  }
}

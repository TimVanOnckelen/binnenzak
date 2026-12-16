/*
 * Maten en rekenwerk van het Levenswiel (#160, docs/specs/weergaven.md §5.2): hoeken van de
 * taartpunten, contrast van de tekst en afkappen van lange teksten. Puur, zonder React of DOM.
 */

/** Meer onderdelen dan dit: het wiel wordt niet getekend, alleen het tekstalternatief (§5.2). */
export const WIEL_MAX = 12
export const WIEL_TITEL_REGELS = 2
export const WIEL_DOEL_REGELS = 4

export interface Taartpunt {
  /** Graden, met de klok mee vanaf 12 uur. `eind - begin` is 360 bij één onderdeel. */
  begin: number
  eind: number
}

/** Gelijke taartpunten, in plan-volgorde, met de klok mee vanaf 12 uur. 1 = volledige ring; 2 = twee helften. */
export function taartpunten(n: number): Taartpunt[] {
  if (!Number.isInteger(n) || n < 1) return []
  const hoek = 360 / n
  return Array.from({ length: n }, (_, i) => ({ begin: i * hoek, eind: (i + 1) * hoek }))
}

const luminantie = (hex: string): number => {
  const kanaal = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * kanaal(0) + 0.7152 * kanaal(1) + 0.0722 * kanaal(2)
}

export const contrast = (a: string, b: string): number => {
  const [hoog, laag] = [luminantie(a), luminantie(b)].sort((x, y) => y - x)
  return (hoog + 0.05) / (laag + 0.05)
}

export const ZWART = '#000000'
export const WIT = '#ffffff'

/** Zwart of wit, wat het hoogste contrast met de vulkleur geeft (haalt altijd minstens 4,58:1). Ongeldige kleur: grijs, dus zwart. */
export function tekstKleur(vul: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(vul)) return ZWART
  return contrast(vul, ZWART) >= contrast(vul, WIT) ? ZWART : WIT
}

/** Breekt platte tekst op woorden in regels van hoogstens `breedte` tekens en kapt af op `maxRegels`, met `…`. */
export function regels(tekst: string, breedte: number, maxRegels: number): string[] {
  const woorden = tekst.split(/\s+/).filter(Boolean)
  const uit: string[] = []
  let huidig = ''
  const duw = (s: string) => {
    uit.push(s)
  }
  for (let w of woorden) {
    while (w.length > breedte) {
      if (huidig) {
        duw(huidig)
        huidig = ''
      }
      duw(w.slice(0, breedte))
      w = w.slice(breedte)
    }
    if (!huidig) huidig = w
    else if (huidig.length + 1 + w.length <= breedte) huidig += ` ${w}`
    else {
      duw(huidig)
      huidig = w
    }
  }
  if (huidig) duw(huidig)
  if (uit.length <= maxRegels) return uit
  const kort = uit.slice(0, maxRegels)
  const laatste = kort[maxRegels - 1]
  kort[maxRegels - 1] = `${laatste.length >= breedte ? laatste.slice(0, breedte - 1) : laatste}…`
  return kort
}

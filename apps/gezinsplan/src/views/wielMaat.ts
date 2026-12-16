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

/* ---------- Meetkunde van het wiel en wat in een taartpunt past ---------- */

export const WIEL_MAAT = 640
export const WIEL_MID = WIEL_MAAT / 2
export const R_BINNEN = 78
export const R_BUITEN = 310
/** Schermen tot deze breedte (px) tonen alleen nummers in het wiel; de tekst staat in de lijst. */
export const WIEL_SMAL_QUERY = '(max-width: 900px)'
/** Vanaf dit aantal onderdelen staan er op elke breedte alleen nummers in het wiel. */
export const WIEL_TITEL_MAX_ONDERDELEN = 4
/** Veilige vulling voor een ongeldige onderdeelkleur. */
export const WIEL_VEILIG = '#cccccc'
/** Breedte van één teken, als deel van de lettergrootte. Bewust ruim: ook brede letters (W, M) in vet passen. */
export const TEKEN_BREEDTE = 0.7
export const REGEL_HOOGTE = 1.25

/** Punt op straal `r` en `graden` (met de klok mee vanaf 12 uur). */
export function wielPunt(r: number, graden: number): readonly [number, number] {
  const a = ((graden - 90) * Math.PI) / 180
  return [WIEL_MID + r * Math.cos(a), WIEL_MID + r * Math.sin(a)] as const
}

/** Middelpunt van de tekst van een taartpunt: halverwege de ring; bij één onderdeel bovenaan. */
export function tekstMidden(begin: number, eind: number, n: number): readonly [number, number] {
  return wielPunt((R_BINNEN + R_BUITEN) / 2, n === 1 ? 0 : (begin + eind) / 2)
}

/** Ligt de rechthoek (middelpunt cx, cy; breedte w; hoogte h) helemaal binnen de taartpunt? Controleert de rand rondom. */
export function rechthoekInPunt(cx: number, cy: number, w: number, h: number, begin: number, eind: number): boolean {
  const stap = 8
  const punten: Array<[number, number]> = []
  for (let x = -w / 2; x <= w / 2 + 0.01; x += Math.min(stap, w / 2 || stap)) {
    punten.push([cx + x, cy - h / 2], [cx + x, cy + h / 2])
  }
  for (let y = -h / 2; y <= h / 2 + 0.01; y += Math.min(stap, h / 2 || stap)) {
    punten.push([cx - w / 2, cy + y], [cx + w / 2, cy + y])
  }
  const vol = eind - begin >= 360
  return punten.every(([x, y]) => {
    const dx = x - WIEL_MID
    const dy = y - WIEL_MID
    const r = Math.hypot(dx, dy)
    if (r < R_BINNEN || r > R_BUITEN) return false
    if (vol) return true
    let hoek = (Math.atan2(dx, -dy) * 180) / Math.PI
    if (hoek < 0) hoek += 360
    // Tolerantie voor afrondingsruis aan de rand.
    return hoek >= begin - 1e-6 && hoek <= eind + 1e-6 && !(eind === 360 && hoek === 0)
  })
}

export interface TitelInPunt {
  regels: string[]
  grootte: number
}

/**
 * De titel in de taartpunt, alleen als ze er zeker in past (hoeken van het tekstvak binnen de punt, met een
 * ruime tekenbreedte). Past ze niet, `null`: dan toont het wiel het nummer en staat de titel in de lijst.
 */
export function titelInPunt(titel: string, begin: number, eind: number, n: number): TitelInPunt | null {
  const grootte = 16
  const [cx, cy] = tekstMidden(begin, eind, n)
  for (let breedte = 16; breedte >= 5; breedte--) {
    const r = regels(titel, breedte, WIEL_TITEL_REGELS)
    const w = Math.max(...r.map((s) => s.length)) * grootte * TEKEN_BREEDTE
    const h = r.length * grootte * REGEL_HOOGTE
    if (rechthoekInPunt(cx, cy, w, h, begin, eind)) return { regels: r, grootte }
  }
  return null
}

/** Lettergrootte van het nummer in een taartpunt; groot genoeg om te lezen, klein genoeg voor 12 punten. */
export const nummerGrootte = (n: number): number => (n > 8 ? 30 : 40)

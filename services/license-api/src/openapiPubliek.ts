// De publieke versie van openapi.yaml voor GET /openapi.yaml (B-43, #118).
// De API toont alleen de publieke endpoints. Het interne server-naar-serverendpoint van de
// meldingsdienst (/v1/intern/*, ADR-0013) en alles wat alleen dat endpoint gebruikt (de
// dienstsleutel, de limiet, de foutmelding en de aggregaten) blijven weg: geen inhoud, maar ook
// geen extra aanvalsoppervlak. Het volledige bestand blijft in de repo.

/** Paden die nooit in de publieke versie komen. */
const INTERNE_PADEN = /^ {2}\/v1\/intern\//

/** Componenten die alleen het interne endpoint gebruikt, per sectie onder `components`. */
export const INTERNE_COMPONENTEN: Readonly<Record<string, readonly string[]>> = {
  securitySchemes: ['dienstsleutel'],
  parameters: ['InternLimit'],
  responses: ['OngeldigeDienstsleutel'],
  schemas: ['TierAggregate', 'TierAggregatesResponse'],
}

const inspringing = (regel: string): number => regel.length - regel.trimStart().length

/**
 * Verwijdert de blokken die op `start` beginnen: de startregel en alle volgende regels die dieper
 * inspringen of leeg zijn, tot de eerste niet-lege regel op hetzelfde of een hoger niveau.
 */
function verwijderBlokken(regels: string[], isStart: (regel: string, sectie: string | null) => boolean): string[] {
  const uit: string[] = []
  let sectie: string | null = null
  for (let i = 0; i < regels.length; i++) {
    const regel = regels[i]
    if (/^ {2}[A-Za-z]+:\s*$/.test(regel)) sectie = regel.trim().slice(0, -1)
    else if (/^\S/.test(regel)) sectie = null
    if (isStart(regel, sectie)) {
      const niveau = inspringing(regel)
      let j = i + 1
      while (j < regels.length && (regels[j].trim() === '' || inspringing(regels[j]) > niveau)) j++
      // Een lege regel vlak voor het volgende blok blijft staan, zodat de opmaak gelijk blijft.
      while (j > i + 1 && regels[j - 1].trim() === '') j--
      i = j - 1
      continue
    }
    uit.push(regel)
  }
  return uit
}

export function publiekeOpenapi(tekst: string): string {
  const regels = tekst.split('\n')
  const zonderPaden = verwijderBlokken(regels, (regel) => INTERNE_PADEN.test(regel))
  const zonderComponenten = verwijderBlokken(zonderPaden, (regel, sectie) => {
    if (sectie === null || inspringing(regel) !== 4) return false
    const naam = regel.trim().replace(/:\s*$/, '')
    return (INTERNE_COMPONENTEN[sectie] ?? []).includes(naam)
  })
  return zonderComponenten.join('\n').replace(/\n{3,}/g, '\n\n')
}

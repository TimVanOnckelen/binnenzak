// Gedeelde teksten voor meldingen, als constanten zodat ze later makkelijk naar i18n verhuizen.

export const TEXT_IMAGE_TOO_LARGE =
  'Deze afbeelding past niet meer in het plan: een plan mag hoogstens 10 MB groot zijn. Verwijder eerst andere afbeeldingen of kies een kleinere.'

// Bestanden openen en bewaren (#11). Nooit een bestandsnaam of inhoud in een melding.
export const TEXT_SAVE_FILE_FAILED = 'Bewaren als bestand is mislukt. Probeer het opnieuw, of exporteer het plan als PNG.'
export const TEXT_FILE_CONFLICT = 'Het bestand is intussen elders gewijzigd. Bewaar je plan als nieuw bestand, zodat er niets verloren gaat.'
export const TEXT_FILE_GONE = 'Het bestand werd niet meer gevonden. Bewaar je plan als nieuw bestand.'
export const TEXT_FILE_NO_PERMISSION = 'Gezinsplan kreeg geen toestemming om in het bestand te schrijven. Bewaar je plan als nieuw bestand.'
export const TEXT_SAVE_AS_NEW = 'Bewaar als nieuw bestand'
export const TEXT_OPEN_FAILED = 'Openen is mislukt. Probeer het opnieuw.'
// Een kopie in de back-ups (#11). Bewust bij elke start opnieuw getoond, tot de gebruiker ze
// verwijdert: anders blijft een kopie van persoonsgegevens onzichtbaar op het toestel staan.
export const TEXT_RECOVERED =
  'Een bewaard plan kon niet geopend worden. Er staat een kopie van op dit toestel, zodat er niets verloren gaat. Bewaar ze als bestand als je ze nog nodig hebt, en verwijder ze daarna van dit toestel.'
export const TEXT_RECOVERED_OLD =
  'Op dit toestel stond nog een ouder plan van een vorige versie van Gezinsplan. Er staat een kopie van op dit toestel. Bewaar ze als bestand als je ze nog nodig hebt, en verwijder ze daarna van dit toestel.'
export const TEXT_RECOVERED_SAVED = 'De kopie is bewaard als bestand. Verwijder ze nu van dit toestel als je ze hier niet meer nodig hebt.'
export const textRecoveredMore = (n: number) => (n === 1 ? ' Daarna volgt nog 1 kopie.' : ` Daarna volgen nog ${n} kopieën.`)
export const TEXT_RECOVERED_SAVE = 'Kopie bewaren als bestand'
export const TEXT_RECOVERED_DELETE = 'Kopie verwijderen'
export const TEXT_RECOVERED_DELETE_CONFIRM =
  'Deze kopie van dit toestel verwijderen? Bewaar ze eerst als bestand als je ze nog nodig hebt. Dit kan niet ongedaan gemaakt worden.'
export const TEXT_RECOVERED_DELETE_FAILED = 'Verwijderen van de kopie is mislukt. Probeer het opnieuw, of wis alle gegevens van dit toestel.'

// StorageBadge (#11).
export const TEXT_BADGE_DEVICE = 'Op dit toestel'
export const TEXT_BADGE_NOT_SAVED = 'niets online'
export const TEXT_BADGE_FAILED = 'bewaren mislukt'
export const TEXT_BADGE_OFF = 'automatisch bewaren staat uit'
export const textBadgeSavedAt = (d: Date) =>
  `bewaard om ${d.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', hour12: false })}`
export const textBadgeFile = (name: string) => `Ook als bestand: ${name}`

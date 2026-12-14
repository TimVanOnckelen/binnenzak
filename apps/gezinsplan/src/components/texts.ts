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

// Modus "gedeeld toestel" (#13, ADR-0007). Opgelegd door de organisatie; de gebruiker kan hem niet uitzetten.
export const TEXT_SHARED_BADGE = 'Gedeeld toestel'
const minutes = (n: number) => (n === 1 ? '1 minuut' : `${n} minuten`)
export const textSharedExplain = (idleMinutes: number) =>
  `Je organisatie heeft dit toestel ingesteld als gedeeld toestel. Gezinsplan bewaart hier niets: je plan blijft alleen in dit tabblad. Alles wordt gewist als je afmeldt, na ${minutes(idleMinutes)} zonder activiteit, of als je het tabblad sluit. Bewaar je plan als bestand als je het later nog nodig hebt.`
export const TEXT_BADGE_TAB_ONLY = 'Alleen in dit tabblad'
export const TEXT_BADGE_SHARED_STATUS = 'wordt gewist bij afmelden'
export const TEXT_SHARED_LOGOUT = 'Afmelden en wissen'
export const TEXT_SHARED_LOGOUT_CONFIRM =
  'Afmelden en alles van Gezinsplan op dit toestel wissen? Ook andere open tabbladen van Gezinsplan worden gesloten en gewist.'
export const TEXT_SHARED_LOGOUT_CONFIRM_UNSAVED =
  'Afmelden en alles van Gezinsplan op dit toestel wissen? Ook andere open tabbladen van Gezinsplan worden gesloten en gewist.\n\nJe plan is nog niet als bestand bewaard en gaat dan verloren. Kies Annuleren en bewaar het eerst als bestand (Bestand > Bewaren als bestand) als je het nog nodig hebt.'
export const TEXT_SHARED_WIPE_INCOMPLETE = 'Niet alles kon gewist worden. Sluit de andere tabbladen van binnenzak.'
export const TEXT_SHARED_LEGAL_NOTE = 'Gedeeld toestel: je plan blijft alleen in dit tabblad. Wij bewaren niets.'
export const TEXT_SESSION_ENDED_TITLE = 'Je sessie is beëindigd'
export const TEXT_SESSION_ENDED =
  'Alles wat je in Gezinsplan deed, is van dit toestel gewist, ook in de andere open tabbladen van Gezinsplan in deze browser. Een plan dat je als bestand bewaarde, staat nog waar je het bewaard hebt.'
export const TEXT_SESSION_ENDED_TAB =
  'Wat in dit tabblad stond, is gewist. Staat Gezinsplan nog in een ander tabblad open, dan wordt dat apart gewist na een tijd zonder activiteit. Kies daar "Afmelden en wissen" om meteen alles te wissen. Een plan dat je als bestand bewaarde, staat nog waar je het bewaard hebt.'
export const TEXT_SESSION_RESTART = 'Nieuwe sessie starten'
export const TEXT_SESSION_ENDING = 'Alles wordt gewist…'
export const TEXT_IDLE_TITLE = 'Werk je nog verder?'
// Geen aftellende seconden: de tekst wordt één keer gezet en zou anders een verkeerde resterende tijd tonen (WCAG 2.2.1).
// De waarschuwing komt hoogstens 60 s vooraf (warningLeadMs), dus "binnen een minuut" klopt altijd.
export const textIdleWarning = () => {
  return `Je was een tijd niet actief. Binnen een minuut wordt alles gewist, omdat dit een gedeeld toestel is. Werk je nog verder, kies dan "Ik werk verder". Niet bewaard werk gaat anders verloren.`
}
export const TEXT_IDLE_CONTINUE = 'Ik werk verder'

// Versleuteling met een wachtwoordzin (#12, spec docs/specs/versleuteling.md §4).
export const TEXT_EXPORT_ENCRYPTED = 'Exporteren als versleuteld bestand'
export const TEXT_PASSPHRASE_EXPORT_TITLE = 'Versleuteld bestand maken'
export const TEXT_PASSPHRASE_EXPORT_INTRO =
  'Wie het bestand krijgt, heeft de wachtwoordzin nodig om het te openen. Geef de zin nooit mee in dezelfde mail of op dezelfde USB-stick.'
/** Verplichte waarschuwing van §4.1, letterlijk. */
export const TEXT_PASSPHRASE_NO_RECOVERY =
  'Wij kunnen deze wachtwoordzin niet herstellen. Vergeet je ze, dan kan niemand dit bestand nog openen.'
export const TEXT_PASSPHRASE_HINT = 'Minstens 12 tekens. Een goede zin is bijvoorbeeld vier of meer losse woorden.'
export const TEXT_PASSPHRASE_LABEL = 'Wachtwoordzin'
export const TEXT_PASSPHRASE_REPEAT_LABEL = 'Wachtwoordzin herhalen'
export const TEXT_PASSPHRASE_SHOW = 'Wachtwoordzin tonen'
export const TEXT_PASSPHRASE_ENCRYPT = 'Versleutelen'
export const TEXT_PASSPHRASE_ENCRYPTING = 'Bezig met versleutelen…'
export const TEXT_PASSPHRASE_READY = 'Het bestand is versleuteld. Bewaar het nu.'
export const TEXT_PASSPHRASE_SAVE = 'Bestand bewaren'
export const TEXT_PASSPHRASE_CANCEL = 'Annuleren'
export const TEXT_PASSPHRASE_SAVE_PLAIN = 'Toch onversleuteld bewaren'
export const TEXT_PASSPHRASE_REOPENED =
  'Je opende een versleuteld bestand. Bewaar het opnieuw versleuteld, of kies bewust om het onversleuteld te bewaren.'
export const TEXT_PASSPHRASE_SAVE_PLAIN_CONFIRM =
  'Onversleuteld bewaren? Wie het bestand heeft, kan het dan lezen zonder wachtwoordzin.'
export const TEXT_PASSPHRASE_OPEN_TITLE = 'Versleuteld bestand openen'
export const TEXT_PASSPHRASE_OPEN_INTRO = 'Dit bestand is versleuteld. Typ de wachtwoordzin om het te openen.'
export const TEXT_PASSPHRASE_OPEN = 'Openen'
export const TEXT_PASSPHRASE_OPENING = 'Bezig met openen…'
export const TEXT_ENCRYPTED_SAVED = 'Versleuteld bestand bewaard'
export const TEXT_ENCRYPTED_SAVED_DOWNLOADS = 'Versleuteld bestand bewaard in je downloads'

// Ontgrendelen met een passkey (#12, laag 2, spec versleuteling.md §3.3 en §3.4).
export const TEXT_PASSKEY_MENU = 'Ontgrendelen met passkey…'
export const TEXT_UNLOCK_TITLE = 'Gezinsplan is vergrendeld'
export const TEXT_UNLOCK_INTRO =
  'Je plan op dit toestel is beveiligd met een passkey. Ontgrendel met Windows Hello, Touch ID, Face ID of de pincode van je toestel.'
export const TEXT_UNLOCK_BUTTON = 'Ontgrendelen met passkey'
export const TEXT_UNLOCK_BUSY = 'Wacht op je passkey…'
export const TEXT_UNLOCK_LOST = 'Passkey kwijt?'
export const TEXT_UNLOCK_LOST_INTRO =
  'Zonder de passkey kan niemand het plan op dit toestel nog openen, ook wij niet. Heb je een bestand van je plan, dan kun je opnieuw beginnen en dat bestand openen.'
export const TEXT_UNLOCK_START_OVER = 'Opnieuw beginnen'
export const TEXT_UNLOCK_START_OVER_CONFIRM =
  'Opnieuw beginnen? Het plan en de kopieën op dit toestel worden gewist. Dit kan niet ongedaan gemaakt worden.'
export const TEXT_PASSKEY_TITLE = 'Ontgrendelen met een passkey'
export const TEXT_PASSKEY_EXPLAIN =
  'Je plan staat altijd versleuteld op dit toestel. Met een passkey opent Gezinsplan het pas na Windows Hello, Touch ID, Face ID of de pincode van je toestel. Zo kan iemand anders op dit toestel het niet zomaar openen.'
/** Verplichte melding van §3.3 stap 1. */
export const TEXT_PASSKEY_NO_RECOVERY =
  'Er is geen herstel. Verdwijnt de passkey (een nieuw toestel, een gewiste sleutelhanger), dan kan niemand het plan op dit toestel nog openen, ook wij niet. Bewaar daarom eerst een back-up als bestand.'
export const TEXT_PASSKEY_BACKUP = 'Eerst een back-up bewaren'
export const TEXT_PASSKEY_TWICE = 'Je toestel vraagt je misschien twee keer om te bevestigen. Dat is normaal.'
export const TEXT_PASSKEY_ENABLE = 'Passkey aanzetten'
export const TEXT_PASSKEY_CONFIRM_AGAIN = 'Nog eens bevestigen'
export const TEXT_PASSKEY_CONFIRM_AGAIN_INTRO = 'De passkey is gemaakt. Bevestig nog één keer, zodat Gezinsplan ze kan gebruiken.'
export const TEXT_PASSKEY_BUSY = 'Bezig met beveiligen…'
export const TEXT_PASSKEY_ON = 'Ontgrendelen met een passkey staat aan op dit toestel.'
export const TEXT_PASSKEY_DISABLE = 'Passkey uitzetten'
export const TEXT_PASSKEY_DISABLE_CONFIRM =
  'Passkey uitzetten? Je plan blijft versleuteld met de sleutel van dit toestel, maar Gezinsplan opent het dan zonder passkey.'
export const TEXT_PASSKEY_DISABLED_NOTE =
  'De passkey zelf blijft in de sleutelhanger van je toestel staan. Je kunt ze daar verwijderen (zoek naar "Gezinsplan op dit toestel").'
export const TEXT_PASSKEY_ORPHAN =
  'Er kan nu een passkey "Gezinsplan op dit toestel" in je sleutelhanger staan die niets doet. Je kunt ze daar verwijderen.'
export const TEXT_PASSKEY_CLOSE = 'Sluiten'
export const TEXT_PASSKEY_ENABLED_NOTICE = 'Ontgrendelen met een passkey staat aan'
export const TEXT_PASSKEY_DISABLED_NOTICE = 'Ontgrendelen met een passkey staat uit'

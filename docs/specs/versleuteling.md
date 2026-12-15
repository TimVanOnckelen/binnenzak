# Spec: versleuteling (toestelsleutel, passkey en wachtwoordzin)

- **Status:** Ontwerp, bij [#12](https://github.com/TimVanOnckelen/binnenzak/issues/12). **Nog na te lezen door iemand met security-ervaring** (ADR-0004). Volgens B-37 gebeurt dat na de pilot en vóór een bredere uitrol, in [#117](https://github.com/TimVanOnckelen/binnenzak/issues/117). #12 mag gemerged worden zonder die review.
- **Bron van de beslissingen:** [ADR-0004](../adr/0004-versleuteling-toestelsleutel-en-passkey.md), B-04, [ADR-0001](../adr/0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](../adr/0003-bestandsformaat-binnenzak-envelop.md). Voor de velden `history`, `comments` en `lock` in een versleuteld bestand: [ADR-0012](../adr/0012-versleuteld-bestand-verbergt-history-comments-lock.md) (aanvaard, B-24). Verder B-25 (alleen PBKDF2), B-26 (minstens 12 tekens), B-36 (hoogstens 2.000.000 iteraties) en B-37 (review en manuele tests na de pilot, #117). Bij twijfel wint een aanvaarde ADR.
- **Licentie:** §5 (het formaat van een versleuteld bestand) hoort bij de open bestandsspec en valt onder CC BY 4.0, zoals `bestandsformaat.md` (B-21).

## 0. Samenvatting

| Laag | Beschermt | Sleutel | Wie merkt iets |
|---|---|---|---|
| 1. Toestelsleutel (standaard) | Records in IndexedDB tegen kopiëren van schijf, back-up of profielmap | Data-sleutel (DEK) als niet-exporteerbare `CryptoKey` in IndexedDB | Niemand |
| 2. Passkey (optioneel) | Idem, plus: zonder biometrie of pincode opent de app de gegevens niet | DEK, omhuld met een sleutel uit WebAuthn-PRF via HKDF | De gebruiker, bij elke start |
| 3. Wachtwoordzin (los bestand) | Een `.binnenzak`-bestand dat het toestel verlaat | Sleutel uit PBKDF2-SHA256 | De gebruiker, bij export en openen |

**Geen eigen cryptografie.** Alles gebeurt met WebCrypto (`crypto.subtle`, `crypto.getRandomValues`) en `navigator.credentials`. Er komt geen nieuwe dependency en geen WASM in v1 (§4.4).

## 1. Dreigingsmodel

### 1.1 Waartegen beschermen we wel

| Dreiging | Laag 1 | Laag 2 | Laag 3 |
|---|---|---|---|
| Iemand kopieert de schijf, een back-up van het toestel of de profielmap van de browser | Ja, zolang de sleutel niet mee leesbaar is (zie §1.2 punt 3) | Ja, behalve voor restanten van vóór de passkey (zie §1.2 punt 4) | n.v.t. |
| Een gestolen laptop zonder schijfversleuteling, aangezet door een ander | Nee: het browserprofiel opent gewoon | Ja: zonder Hello, Touch ID of Face ID geen ontsleuteling | n.v.t. |
| Een bestand belandt bij de verkeerde ontvanger (mail, USB) | n.v.t. | n.v.t. | Ja, zolang de zin sterk genoeg is |
| binnenzak zelf (wij) | Ja: wij hebben geen sleutel (ADR-0004 alternatief D) | Ja | Ja |

### 1.2 Waartegen **niet**, en dat zeggen we eerlijk

1. **Iemand in hetzelfde browserprofiel** (laag 1). De app ontsleutelt automatisch. Dat lost B-01/ADR-0007 op (gedeelde modus, #13), niet cryptografie.
2. **Code die in onze origin draait** (XSS, een kwaadaardige dependency, een browserextensie met toegang tot de pagina). Die kan de sleutel gebruiken om te ontsleutelen, ook al kan ze hem niet exporteren. Onze verdediging daar is de CSP en de sanitizer, niet de versleuteling.
3. **Malware met toegang tot het browserprofiel.** Een niet-exporteerbare `CryptoKey` staat toch ergens in de opslag van de browser, op de meeste platformen **niet** beschermd door het besturingssysteem (geen TPM of Keychain). Wie het hele profiel kopieert, inclusief de IndexedDB van de sleutels, kan met moeite de sleutel terugvinden. Laag 1 maakt een losse kopie van de gegevens onleesbaar en verhoogt de drempel, maar is geen bescherming tegen een vastberaden aanvaller met het volledige profiel. **Dit moet de security-reviewer bevestigen of nuanceren.** Laag 2 heeft die zwakte niet: de omhullende sleutel komt uit de authenticator en wordt nooit bewaard.
4. **Restanten op schijf.** Een verwijderd of overschreven record, of een verwijderd sleutelrecord, kan in de bestanden van de browser (LevelDB, SQLite) blijven staan tot die ze compacteert. Wij kunnen dat compacteren niet afdwingen. Concreet:
   - **Passkey aanzetten.** We maken een **nieuwe** DEK en versleutelen alles opnieuw (§3.3). Zo is wat **na** het aanzetten geschreven wordt alleen met de passkey te openen. Het oude `dek`-record (de toestel-DEK) en de ciphertext die ermee gemaakt werd, kunnen echter samen als restant blijven staan. Wie een kopie van het profiel heeft, kan daarmee de toestand van **vóór** het aanzetten reconstrueren. Een nieuwe DEK beschermt die oude restanten niet.
   - **Migratie van #11.** De eerste start na de update overschrijft de onversleutelde records van #11 (`replaceTexts`). De **klare tekst** van vóór de update kan als restant blijven staan, ook met een passkey.
   - **Wissen.** "Gegevens van dit toestel wissen" en "Opnieuw beginnen" wissen eerst de records en daarna de sleutel (§11 punt 13). De restanten van de records zijn dan alleen nog te openen als ook het verwijderde sleutelrecord als restant overblijft.
   - **Wat wel helpt:** versleuteling van de schijf van het toestel (BitLocker, FileVault, de standaard op iOS en Android) tegen een kopie van een uitgeschakeld toestel, en een nieuw browserprofiel na het wissen. De app zegt daarom "beter beschermd", niet "beschermd" (`versleuteling.info.*`). **Mee te nemen in de security-review (#117) en de DPIA (#32).**
5. **Een zwakke wachtwoordzin** (laag 3). Een bestand kan offline onbeperkt aangevallen worden. Alleen de lengte van de zin helpt.
6. **Inhoud in het geheugen.** JavaScript kan geheugen niet betrouwbaar wissen. We houden sleutels en klare tekst niet langer vast dan nodig, maar beloven niets.
7. **Metadata.** Bestandsnaam, grootte, `id`, `createdAt` en `updatedAt` blijven zichtbaar (ADR-0012 punt 2).
8. **Recente documenten** (B-30, [`startscherm.md`](startscherm.md) §4–§5). De IndexedDB-database `binnenzak-recent` is **niet** versleuteld. Wie een kopie van het browserprofiel heeft, leest er per app tot 10 document-UUID's uit, elk met het tijdstip (op de milliseconde) waarop het laatst geopend of aangemaakt werd. Dat verraadt geen inhoud of namen, maar wel **wanneer op dit toestel met welk plan gewerkt werd** (een gebruiksgegeven). In de modus `shared` (B-01) wordt die database niet aangemaakt.

Deze lijst komt (in begrijpelijke taal) in de gebruikersdocumentatie en de DPIA (#32), zoals ADR-0004 vraagt.

## 2. Algoritmes en parameters

| Doel | Algoritme | Parameters |
|---|---|---|
| Records en bestanden versleutelen | AES-GCM | sleutel 256 bit, IV 96 bit willekeurig per versleuteling, tag 128 bit (standaard van WebCrypto) |
| DEK omhullen (laag 2) | AES-KW (RFC 3394) | KEK 256 bit. Deterministisch, geen IV nodig |
| PRF-uitvoer naar KEK | HKDF-SHA256 | `salt` 32 willekeurige bytes (bewaard), `info` = UTF-8 `binnenzak/v1/passkey-kek/<app>` |
| Wachtwoordzin naar sleutel | PBKDF2-HMAC-SHA256 | **600.000** iteraties (schrijven), salt 16 willekeurige bytes, uitvoer 256 bit |
| Willekeur | `crypto.getRandomValues` | nooit `Math.random` |

Waarom deze keuzes:
- **AES-GCM 256**: ADR-0004, overal in WebCrypto.
- **AES-KW** voor het omhullen: gemaakt voor sleutels, met een ingebouwde integriteitscontrole, zodat een verkeerde PRF-uitvoer een fout geeft in plaats van een verkeerde sleutel.
- **Willekeurige IV's**: met 96 bit is de kans op een botsing verwaarloosbaar zolang één sleutel minder dan 2^32 keer versleutelt (NIST SP 800-38D). Autosave om de 600 ms is in het slechtste geval ±50.000 versleutelingen per werkdag: die grens halen we niet in de levensduur van een toestel. Een teller zou een gedeelde, betrouwbare staat tussen tabbladen vragen, en dat is complexer en foutgevoeliger.
- **PBKDF2 in plaats van Argon2id**: zie §4.4.

### 2.1 Codering

- Bytes in JSON: **base64 met padding** (RFC 4648 §4), behalve het `credentialId`, dat **base64url zonder padding** is (zoals WebAuthn).
- Tekst naar bytes: UTF-8 (`TextEncoder`). Een wachtwoordzin wordt eerst **NFC-genormaliseerd** (`String.prototype.normalize('NFC')`), zodat dezelfde zin op macOS en Windows dezelfde bytes geeft. Geen `trim`.
- Een lezer weigert base64 met ongeldige tekens of een verkeerde lengte (§6, `ongeldige-versleuteling`).

## 3. Lokale opslag (laag 1 en 2)

### 3.1 Sleutelhiërarchie

```
laag 1:  DEK (AES-GCM, niet-exporteerbaar) ── staat als CryptoKey in de sleutelopslag
laag 2:  PRF-uitvoer ─HKDF→ KEK (AES-KW) ─omhult→ DEK ── alleen de omhulde DEK staat in de sleutelopslag
records: tekst ─AES-GCM(DEK)→ { iv, ct }
```

- **Eén DEK per app** (per IndexedDB-database `binnenzak-<app>`, architectuur §5.4).
- In laag 1 is de "toestelsleutel" uit ADR-0004 de DEK zelf: een `CryptoKey` met `extractable: false`, aangemaakt met `generateKey` bij de eerste start.
- Om de DEK te kunnen omhullen (laag 2) moet ze op dat moment exporteerbaar zijn. Een niet-exporteerbare sleutel kan WebCrypto niet omhullen. Daarom maken we bij het aanzetten van de passkey een **nieuwe** DEK met `extractable: true`, omhullen we die meteen, en gebruiken we daarna alleen de versie die `unwrapKey` met `extractable: false` teruggeeft. De exporteerbare versie leeft alleen binnen één functie en wordt nooit bewaard.

### 3.2 De sleutelopslag

Een aparte IndexedDB-database **`binnenzak-<app>-sleutels`**, versie 1, met één object store `keys` (`keyPath: 'id'`) en één record met `id: 'dek'`.

Waarom apart: de opslag-connector (`@binnenzak/connectors`) blijft generiek en kent geen sleutels; `clear()` van de connector wist de sleutel niet per ongeluk mee terwijl er nog records zijn.

```ts
type KeyRecord =
  | { id: 'dek'; v: 1; mode: 'toestel'; key: CryptoKey; createdAt: string }
  | {
      id: 'dek'; v: 1; mode: 'passkey'; createdAt: string
      wrapped: ArrayBuffer        // AES-KW(KEK, DEK), 40 bytes
      credentialId: string        // base64url
      prfSalt: ArrayBuffer        // 32 bytes, invoer voor PRF
      hkdfSalt: ArrayBuffer       // 32 bytes
    }
```

- Het record bevat **geen** namen, e-mailadressen of inhoud.
- **Aanmaken is atomair:** `store.add()` (niet `put`). Starten twee tabbladen tegelijk, dan faalt één `add` met `ConstraintError`. Dat tabblad leest de sleutel van het andere en gebruikt die. Zonder deze regel versleutelen twee tabbladen met twee verschillende sleutels, en is de helft van de gegevens verloren.
- Een `CryptoKey` gaat via structured clone in IndexedDB. Dat werkt in Chromium, Firefox, WebKit en in Node 22 met `fake-indexeddb` (gecontroleerd).

### 3.3 Toestanden en overgangen

| Toestand | Wanneer | De app |
|---|---|---|
| `geen-sleutel` | Eerste start, geen record | Maakt een DEK (laag 1) met `add`, versleutelt bestaande onversleutelde records (§3.5), gaat naar `open` |
| `open` | DEK in het geheugen | Werkt normaal |
| `vergrendeld` | Laag 2 en de DEK zit nog niet in het geheugen | Toont het ontgrendelscherm. Leest of schrijft **geen** records |
| `sleutel-kwijt` | Er zijn versleutelde records, maar geen sleutelrecord | Melding (§6). Biedt "Opnieuw beginnen" aan, wat de records wist na bevestiging |

Overgangen:
- **Passkey aanzetten** (`open` → `open`, mode `passkey`), in deze volgorde:
  1. Melding dat er geen herstel is als de passkey verdwijnt, met een knop om eerst een back-up te exporteren.
  2. Passkey registreren en de PRF-uitvoer ophalen (§3.4).
  3. Nieuwe DEK, KEK via HKDF, `wrapKey`.
  4. De omhulde DEK bewaren als **tijdelijk** record `id: 'dek-nieuw'` (passkey-vorm), met `add`.
  5. Alle records opnieuw versleutelen met de nieuwe DEK, in één transactie (§3.5).
  6. In één transactie van de sleutelopslag `dek` verwijderen en `dek-nieuw` als `dek` bewaren.

  Faalt een stap tot en met 4, dan verwijdert de app `dek-nieuw` en is er niets veranderd. Stopt het tussen 5 en 6 (tabblad gesloten), dan vindt de volgende start twee records. De app probeert dan één record te openen met `dek` (zonder passkey). Lukt dat, dan is stap 5 niet gebeurd en verwijdert ze `dek-nieuw`. Lukt het niet, dan vraagt ze de passkey en voert ze stap 6 alsnog uit.
- **Passkey uitzetten** (`open` → `open`, mode `toestel`): `unwrapKey` met `extractable: false`, dat resultaat als `CryptoKey` bewaren in plaats van het passkey-record. Geen herversleuteling nodig. De passkey zelf blijft in de sleutelhanger van het toestel staan (zie §3.4, opruimen).
- **Ontgrendelen** (`vergrendeld` → `open`): `navigator.credentials.get` met PRF (§3.4), HKDF, `unwrapKey`. Faalt `unwrapKey`, dan code `passkey-past-niet`.
- **Vergrendelen**: bij het sluiten of herladen van het tabblad verdwijnt de DEK uit het geheugen. Automatisch vergrendelen bij inactiviteit valt buiten deze spec (§9).

### 3.4 WebAuthn met PRF

**Registreren** (`navigator.credentials.create`):

```ts
{
  publicKey: {
    rp: { name: 'binnenzak' },                   // rp.id = standaard de host van de origin
    user: {
      id: <16 willekeurige bytes>,
      name: 'Gezinsplan op dit toestel',          // geen naam of e-mail van de gebruiker
      displayName: 'Gezinsplan op dit toestel',
    },
    challenge: <32 willekeurige bytes>,
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
    attestation: 'none',
    extensions: { prf: { eval: { first: prfSalt } } },
  },
}
```

- Lees `getClientExtensionResults().prf`. Is `enabled` niet `true`, dan heeft dit toestel geen PRF: code `prf-niet-beschikbaar`, de app blijft in laag 1.
- Geeft `create` geen `results.first` terug (sommige platformen leveren PRF pas bij `get`), dan volgt meteen een `get` (hieronder). Dat vraagt de gebruiker een tweede keer te bevestigen. Dat zeggen we vooraf in de UI.
- **Vooraf controleren:** als `PublicKeyCredential.getClientCapabilities` bestaat en `extension:prf` `false` geeft, toont de app de knop "Ontgrendelen met passkey" niet, maar een uitleg. Zo maken we geen nutteloze passkey aan.
- **Wees-passkeys:** valt PRF pas na `create` weg, dan staat er een passkey in de sleutelhanger die niets doet. Als `PublicKeyCredential.signalUnknownCredential` bestaat, melden we die. Anders legt de melding uit hoe de gebruiker ze zelf verwijdert.

**Ontgrendelen** (`navigator.credentials.get`):

```ts
{
  publicKey: {
    challenge: <32 willekeurige bytes>,
    allowCredentials: [{ type: 'public-key', id: credentialId }],
    userVerification: 'required',
    extensions: { prf: { eval: { first: prfSalt } } },
  },
}
```

- We **verifiëren de assertie niet**: er is geen server, en dat hoeft ook niet. Het geheim is de PRF-uitvoer. Een vervalste of verkeerde uitvoer geeft een fout in `unwrapKey` (AES-KW controleert de integriteit).
- De PRF-uitvoer (32 bytes) gaat meteen naar `importKey('raw', …, 'HKDF', false, ['deriveKey'])` en wordt nergens bewaard.
- `userVerification: 'required'`: zonder biometrie of pincode geen PRF-uitvoer.
- De browser hasht `prfSalt` zelf met een vast voorvoegsel voor de authenticator. Daar doen we niets aan.
- **Gesynchroniseerde passkeys** (iCloud-sleutelhanger, Google Wachtwoordmanager) geven op elk toestel dezelfde PRF-uitvoer. Dat is geen probleem: de omhulde DEK staat alleen op dit toestel.
- Het `rp.id` is de host. Op `localhost` en in previews werkt een passkey dus niet met die van productie. Dat is goed zo.

**Wat ik niet zeker weet (na te gaan in de testmatrix, §8.3):**
- PRF met **Windows Hello** in Chrome: ondersteund vanaf een recente versie van Windows 11. Op Windows 10 en oudere builds van Windows 11 verwacht ik `prf-niet-beschikbaar`.
- PRF in **Safari**: vanaf macOS 15 en iOS 18 voor passkeys in de iCloud-sleutelhanger. Of PRF ook bij `create` resultaten geeft, verschilt per versie.
- Hoe passkey-managers van derden (1Password, Bitwarden) zich gedragen.

### 3.5 Formaat van een record en (her)versleutelen

De connector bewaart tekst (`StoredDoc.text`, `BackupRecord.text`). Een versleuteld record is die tekst vervangen door:

```json
{"bz":"rec","v":1,"alg":"A256GCM","iv":"<base64, 12 bytes>","ct":"<base64, ciphertext+tag>"}
```

- **AAD** = UTF-8 van `binnenzak/v1/record/<app>/doc/<id>` voor een document en `binnenzak/v1/record/<app>/backup` voor een back-up. Zo kan een document niet onder een ander id gezet worden zonder dat ontsleutelen faalt. (Een back-up krijgt zijn id pas bij het toevoegen, dus zonder id.)
- **Meta** (`current`, `migratedFromLocalStorage`) blijft onversleuteld: dat zijn alleen ID's en vlaggen, geen inhoud. `StoredDoc.name` is bij de app altijd `gezinsplan` (`RECORD_NAME`). Een nieuwe meta-sleutel of naam met inhoud vraagt een aanpassing van deze spec.
- **Recente documenten** (`binnenzak-recent`, B-30): ook onversleuteld, als uitzondering op "de toestelsleutel versleutelt alle lokale opslag" (ADR-0004). Velden per record: `id` (`<app>:<kind>:<key>`), `v` (vast getal), `app` (allowlist-patroon), `kind` (vaste waarde `indexeddb`), `key` (een UUID, door de module gevalideerd) en `at` (ISO-tijdstip). Hoogstens 10 records per app. **Waarom onversleuteld:** de launcher (#106) en het startscherm moeten de lijst kunnen lezen zonder ontgrendelde sleutel (laag 2, toestand `vergrendeld`), en geen enkel veld bevat inhoud of namen. **Wat wel lekt:** `at` is een gebruiksgegeven (§1.2 punt 8). Het is het eerste onversleutelde gebruikstijdstip in de lokale browseropslag: wie een kopie van het browserprofiel heeft, ziet per app tot 10 tijdstippen waarop met een document gewerkt werd. Het `updatedAt` van §1.2 punt 7 is geen precedent: dat staat in de envelop van een exportbestand, niet in IndexedDB. Dit restrisico moet de DPO aanvaarden in de DPIA (#32). Een nieuw veld met inhoud of namen (bv. een titel of bestandsnaam) vraagt een aanpassing van deze spec **en** versleuteling met de toestelsleutel (`encryptRecord`, AAD `binnenzak/v1/record/<app>/recent/<id>`, startscherm §4.3).
- **Waar:** een wrapper `createEncryptedStore(inner: LocalStore, keys)` in `@binnenzak/core`, die `LocalStore` implementeert. De IndexedDB-connector blijft ongewijzigd, behalve één nieuwe atomaire methode (hieronder).
- **Asynchroon en transacties:** WebCrypto is asynchroon en een IndexedDB-transactie sluit zodra er geen verzoek meer loopt. Daarom versleutelt de wrapper **eerst** en geeft ze daarna de klare ciphertext-tekst aan de connector. De `ifMatch`/etag-logica van #11 blijft zo werken.
- **Alles opnieuw versleutelen** (eerste start na de update, en bij het aanzetten van de passkey): lees alle documenten (met etag) en back-ups, ontsleutel of neem de oude klare tekst, versleutel met de nieuwe DEK, en schrijf alles in **één** transactie met een nieuwe connector-methode `replaceTexts({ docs: [{ id, etag, text }], backups: [{ id, text }], meta })`. Een gewijzigde etag geeft `ConflictError` en niets gebeurt: dan opnieuw lezen en proberen (maximaal 3 keer, daarna melding). In dezelfde transactie zet de wrapper meta `encryptedV1: true`.
- **Onversleutelde records na `encryptedV1`:** een record zonder het `bz:"rec"`-formaat terwijl de vlag staat, is onverwacht. De wrapper geeft dan `StorageError('Onversleuteld')` en behandelt het zoals een onleesbaar record van #11 (naar de back-ups, die het **wel** versleutelen).

## 4. Wachtwoordzin (laag 3)

### 4.1 Wanneer

- Bij **Exporteren als versleuteld bestand**: de gebruiker kiest een zin, typt die twee keer, en ziet de melding "Wij kunnen deze wachtwoordzin niet herstellen. Vergeet je ze, dan kan niemand dit bestand nog openen."
- Bij **openen** van een bestand met `encryption` ≠ `null`: de app vraagt de zin.
- Een geopend versleuteld bestand wordt na het openen **lokaal met de DEK** bewaard (laag 1 of 2), niet met de zin. De zin en de afgeleide sleutel blijven niet bewaard.
- **Geen stille klare kopie:** heeft de gebruiker een versleuteld bestand geopend, dan stelt "Bewaren in bestand" standaard opnieuw de versleutelde export voor. Onversleuteld bewaren kan, maar alleen met een expliciete keuze. Zo'n bestand wordt niet gekoppeld voor overschrijven (`canLinkOpenedFile` geeft `false`).
- **Ook geen stille klare kopie via PNG, SVG of afdrukken** (review van #12): "Exporteren als PNG", "Exporteren als SVG" (in het menu en in de laatste stap) en "Afdrukken" (ook "Opslaan als PDF" in het afdrukvenster) maken een onversleutelde kopie. Kwam het getoonde plan uit een versleuteld bestand, dan vraagt de app eerst dezelfde bevestiging als bij "Toch onversleuteld bewaren" (`versleuteling.passphraseSavePlainConfirm`). Annuleren maakt geen kopie. Dat geldt voor het eigen plan (`fromEncryptedFile`, ook na herladen) en voor een alleen-lezen plan dat uit een versleuteld bestand geopend werd. Afdrukken via de browser zelf (Ctrl+P) zonder de knop toont een lege pagina: de app verbergt alles behalve de afdrukafbeelding, en die bestaat dan niet.

### 4.2 Eisen aan de zin

- Minimaal **12 tekens** (na NFC), maximaal 1024. Geen regels over hoofdletters of cijfers (toegankelijkheid, NIST SP 800-63B).
- Plakken en wachtwoordmanagers mogen (`autocomplete="new-password"` bij export, `current-password` bij openen). Een knop toont of verbergt de zin.
- **Behalve in de modus `shared`** (B-01, ADR-0007): daar krijgen het formulier en de velden `autocomplete="off"` en de negeer-attributen van de gangbare wachtwoordmanagers (`data-1p-ignore`, `data-lpignore`, `data-bwignore`, `data-form-type="other"`). Waarom: de wipe van de sessie wist de opgeslagen wachtwoorden van de browser niet, dus een opgeslagen zin blijft achter voor de volgende gebruiker van het profiel, en met profielsynchronisatie gaat ze naar de leverancier van de browser (ADR-0010). Het veld blijft `type="password"` (anders leest een schermlezer de zin voor). **Restrisico:** Chrome negeert `autocomplete="off"` voor de vraag "Wachtwoord opslaan?" en kan die toch tonen; klikt de gebruiker daarop, dan blijft de zin in het profiel. Na te gaan in de manuele testmatrix (#117).
- Een voorbeeld van een goede zin in de hulptekst: vier of meer losse woorden. Een generator valt buiten scope (§9).
- Minimumlengte van 12 **bevestigd door de PO** (2026-12-14). De security-reviewer kan nog bijsturen.

### 4.3 Afleiden

```
key = PBKDF2(hash=SHA-256, password=UTF-8(NFC(zin)), salt=16 willekeurige bytes, iterations=600000) → AES-GCM 256, niet-exporteerbaar, ['encrypt'] of ['decrypt']
```

- Een lezer accepteert `iterations` van **100.000 tot en met 2.000.000** (B-36, constanten `MIN_ITERATIONS` en `MAX_ITERATIONS` in `packages/core/src/crypto/fileCrypto.ts`). Lager: te zwak, waarschijnlijk niet van ons. Hoger: een vervalst bestand dat de tab te lang laat hangen. Met 2.000.000 is dat hoogstens enkele seconden, dus er is geen annuleerknop nodig. Buiten die grenzen: `ongeldige-versleuteling`, zonder af te leiden.
- Ook de schrijver blijft binnen die grenzen: `encryptEnvelope` weigert een `iterations` buiten [100.000, 2.000.000] met `ongeldige-versleuteling`. Zo maakt de app nooit een bestand dat ze zelf niet kan openen.
- `deriveKey` is asynchroon en blokkeert de UI niet. Op een oudere iPad kan het ±1 s duren: de UI toont een bezig-toestand met `aria-live`.

### 4.4 Waarom PBKDF2 en (nog) geen Argon2id

ADR-0004 noemt Argon2id via WASM, met PBKDF2-SHA256 (≥ 600.000 iteraties) als terugval. Voor v1 kiezen we **alleen PBKDF2**, omdat:
- WASM laden vraagt `'wasm-unsafe-eval'` in `script-src` van de CSP (`hosting/security-headers.json`, Edge Rules bij Bunny, meta-tag, tests). Dat verzwakt de CSP voor de hele app.
- Een Argon2-WASM is een nieuwe runtime-dependency in de code die de zin ziet, die we moeten auditen en onderhouden (B-13).
- PBKDF2 zit in WebCrypto, op elk ondersteund platform, zonder extra code.

Het formaat laat Argon2id later toe (`kdf: "argon2id"`, §5). Een lezer die het niet kent, geeft `onbekende-versleuteling`. **Bevestigd door de PO (2026-12-14):** alleen PBKDF2 in v1, binnen ADR-0004 (de terugval als enige keuze).

## 5. Een versleuteld `.binnenzak`-bestand

Volgt de vorm van ADR-0003 en `bestandsformaat.md` §2. Welke velden in de ciphertext zitten, volgt **ADR-0012 (aanvaard, B-24)**.

### 5.1 Envelop

```jsonc
{
  "formatVersion": 1,
  "app": "gezinsplan",
  "schemaVersion": 2,
  "kind": "document",
  "id": "4b7a…",
  "createdAt": "2026-12-14T09:00:00.000Z",
  "updatedAt": "2026-12-14T10:30:00.000Z",
  "lock": null,
  "history": [],
  "comments": [],
  "encryption": {
    "alg": "AES-GCM-256",
    "kdf": "PBKDF2-SHA256",
    "params": { "iterations": 600000, "salt": "<base64, 16 bytes>" },
    "iv": "<base64, 12 bytes>",
    "keyRef": null
  },
  "payload": "<base64 van ciphertext+tag>"
}
```

| Veld | Waarde |
|---|---|
| `encryption.alg` | `"AES-GCM-256"`. Andere waarden: `onbekende-versleuteling` |
| `encryption.kdf` | `"PBKDF2-SHA256"`. Gereserveerd: `"argon2id"`. `null` is gereserveerd voor een sleutel zonder zin (bv. `keyRef` naar een sleutel van de organisatie), niet in v1 |
| `encryption.params` | Bij PBKDF2: `iterations` (integer, §4.3) en `salt` (base64, ≥ 16 bytes). Onbekende velden blijven behouden |
| `encryption.iv` | base64, precies 12 bytes |
| `encryption.keyRef` | `null` in v1 |
| `payload` | base64 van de uitvoer van `encrypt` |

### 5.2 Binnenste object (de klare tekst)

UTF-8 van `JSON.stringify` van:

```jsonc
{ "payload": { /* de app-payload */ }, "history": [ ], "comments": [ ], "lock": null }
```

Na ontsleutelen zet de lezer die vier velden in de envelop, zet hij `encryption` op `null`, en gaat hij verder met het gewone pad van `bestandsformaat.md` (`readEnvelope` → `migrate()` → normaliseren en saniteren). **Het binnenste object is onbetrouwbare invoer**, net als een onversleuteld bestand.

### 5.3 Associated data

AAD = UTF-8 van:

```js
JSON.stringify(["binnenzak-envelop", 1, formatVersion, app, schemaVersion, kind, id, createdAt, updatedAt, alg, kdf, iterations, salt])
```

Een array van primitieve waarden, dus de volgorde ligt vast. Wie `app`, `schemaVersion` of de parameters wijzigt, doet het ontsleutelen falen. Onbekende velden in de envelop vallen **niet** onder de AAD (ADR-0012 punt 3).

### 5.4 Bestanden die al bestaan

- Er bestaan geen echte versleutelde bestanden van ons: tot #12 weigerde elke lezer ze (ADR-0012 punt 5).
- De fixture `geldig/versleuteld.binnenzak` van #10 heeft `alg: "AES-GCM"`, `kdf: null` en `keyRef: "toestel"`, met nep-ciphertext. Die vorm kent v1 niet. Ze blijft **schema-geldig** (het schema legt `alg` en `kdf` niet vast, zodat later andere waarden kunnen), maar de app geeft er `onbekende-versleuteling` voor. De tests die deze fixture nu als `versleuteld` verwachten, worden aangepast.
- De echte fixture voor v1 is `geldig/versleuteld-pbkdf2.binnenzak` (§8.1 test 19).

### 5.5 Waar de code komt

- `packages/core/src/crypto/fileCrypto.ts`: `encryptEnvelope(env, zin)` en `decryptEnvelope(env, zin)`, asynchroon. `decryptEnvelope` controleert eerst de vorm (§6 `ongeldige-versleuteling`, `onbekende-versleuteling`), leidt dan pas af, en geeft een envelop met `encryption: null` terug.
- `readEnvelope` blijft **synchroon** en blijft bij `encryption` ≠ `null` de code `versleuteld` gooien. Die code betekent vanaf nu intern: "eerst `decryptEnvelope`". Het pad om een bestand te openen vangt ze op en vraagt de zin. De gebruiker ziet de melding van `versleuteld` niet meer, behalve in een pad dat geen zin kan vragen.
- De lokale opslag (`storageMigration.ts`) houdt `versleuteld` in `PROTECTED`: een lokaal record met een versleutelde envelop hoort niet te bestaan (§4.1: lokaal bewaren we met de DEK, met `encryption: null`), en wordt dus nooit overschreven maar als back-up bewaard.

### 5.6 Schema

`packages/core/schema/envelope.v1.schema.json` krijgt, als `encryption` een object is: `history` met `maxItems: 0`, `comments` met `maxItems: 0` en `lock` `null` (volgens ADR-0012), en de velden van §5.1 met hun formaat. `additionalProperties` blijft open.

## 6. Foutgevallen

Elke fout heeft een **code**. De melding komt uit een vaste tekst. Fouten, logs en het diagnoserapport bevatten **nooit** inhoud, de zin, sleutels, PRF-uitvoer, `credentialId`, IV's, salts of ciphertext (ADR-0001, B-16). Een fout van de browser gaat alleen met haar `name` door (zoals `errors.ts` van #11).

| Code | Wanneer | Gedrag | Melding (nl-BE) |
|---|---|---|---|
| `verkeerde-zin` | `decrypt` faalt (`OperationError`) bij een bestand | Opnieuw vragen. Geen limiet op pogingen (aanval kan toch offline) | De wachtwoordzin klopt niet, of het bestand is beschadigd. Probeer opnieuw. |
| `onbekende-versleuteling` | `alg` of `kdf` onbekend | Weigeren | Dit bestand is versleuteld op een manier die deze versie niet kent. Werk de app bij en probeer opnieuw. |
| `ongeldige-versleuteling` | `encryption` of `payload` heeft niet de vorm van §5 (base64, lengtes, iteraties buiten de grenzen) | Weigeren, zonder te ontsleutelen | Dit bestand is beschadigd en kon niet geopend worden. |
| `zin-te-kort` | Minder dan 12 tekens bij export | Niet exporteren | Kies een wachtwoordzin van minstens 12 tekens. Een paar losse woorden werkt goed. |
| `zinnen-verschillen` | Twee keer verschillend getypt | Niet exporteren | De twee wachtwoordzinnen zijn niet gelijk. |
| `prf-niet-beschikbaar` | Geen PRF op dit toestel of in deze browser | Blijven in laag 1 | Ontgrendelen met een passkey kan niet op dit toestel. Je gegevens blijven versleuteld met de sleutel van dit toestel. |
| `passkey-geannuleerd` | `NotAllowedError` (gebruiker annuleert, of time-out) | Terug naar het vorige scherm | Het ontgrendelen is afgebroken. Probeer opnieuw. |
| `passkey-past-niet` | `unwrapKey` faalt, of geen PRF-uitvoer bij `get` | Opnieuw proberen aanbieden | Deze passkey opent de gegevens op dit toestel niet. Kies de passkey die je voor Gezinsplan maakte. |
| `sleutel-kwijt` | Versleutelde records, geen sleutelrecord (bv. deels gewiste browsergegevens) | "Opnieuw beginnen" na bevestiging | De gegevens op dit toestel kunnen niet meer geopend worden. Heb je een back-up, open die dan. |
| `geen-webcrypto` | `crypto.subtle` ontbreekt (geen veilige context, zeer oude browser) | Niet lokaal bewaren, zoals bij een geblokkeerde IndexedDB (#11) | Deze browser kan je gegevens niet veilig bewaren. Exporteer je plan voor je het venster sluit. |
| `herversleutelen-mislukt` | `replaceTexts` faalt drie keer met `ConflictError` | Niets veranderd, opnieuw proberen aanbieden | Het beveiligen is niet gelukt, omdat Gezinsplan in een ander tabblad open staat. Sluit de andere tabbladen en probeer opnieuw. |

De code `versleuteld` uit `bestandsformaat.md` §7 blijft bestaan als interne code van het synchrone `readEnvelope` (§5.5). Zijn melding wordt: "Dit bestand is versleuteld. Open het via Openen, dan vraagt Gezinsplan de wachtwoordzin."

## 7. Beveiligingsoverwegingen

1. **Geen eigen primitieven.** Alleen `crypto.subtle` (`generateKey`, `encrypt`, `decrypt`, `importKey`, `deriveKey`, `wrapKey`, `unwrapKey`) en `crypto.getRandomValues`. Geen eigen implementatie van base64 in een veiligheidspad als de browser er een levert (`Uint8Array.fromBase64` waar beschikbaar, anders één kleine, geteste helper).
2. **Niet-exporteerbaar waar het kan.** De DEK in gebruik, de KEK en de sleutel uit de zin hebben `extractable: false`. De enige uitzondering is de nieuwe DEK tijdens het omhullen (§3.1).
3. **Sleutelgebruik beperken.** Elke sleutel krijgt alleen de `usages` die ze nodig heeft (`encrypt`/`decrypt`, of `wrapKey`/`unwrapKey`).
4. **Een IV wordt nooit hergebruikt** met dezelfde sleutel: elke versleuteling vraagt een nieuwe IV. Een test controleert dat twee keer hetzelfde versleutelen twee verschillende IV's en ciphertexts geeft.
5. **AAD** bindt records aan hun id en bestanden aan hun leesbare envelop (§3.5, §5.3).
6. **Niets in logs.** Geen `console.*` met sleutels, zinnen, PRF-uitvoer, salts, IV's, `credentialId` of klare tekst. De privacy-guard en een test met markeerteksten bewaken dat.
7. **Geen netwerk.** WebAuthn praat met de authenticator, niet met een server. Er komt **geen** nieuw domein, geen wijziging aan `connect-src`, en geen nieuwe dependency. De `Permissions-Policy` blokkeert `publickey-credentials-get` en `-create` niet (standaard `self`). Zo laten.
8. **Geen herstel, geen escrow** (ADR-0004 alternatief D). Wie de passkey verliest of de browsergegevens wist, verliest de lokale gegevens. De UI zegt dat bij het aanzetten, en B-03 (back-upherinnering) blijft.
9. **Safari wist opslag** van een site zonder interactie na 7 dagen (als de app niet geïnstalleerd is). Dan verdwijnen sleutel en records samen. Dat risico bestond al bij #11. `navigator.storage.persist()` vragen helpt in sommige browsers: de bouwer zet dat aan bij de eerste start, zonder dat de app ervan afhangt.
10. **Onbetrouwbare bestanden.** Een versleuteld bestand kan iteraties, lengtes en base64 vervalsen. De lezer controleert de vorm vóór het afleiden of ontsleutelen (DoS, §4.3), en saniteert na het ontsleutelen zoals elk ander bestand.
11. **Tijd.** We vergelijken geen geheimen zelf (geen `===` op sleutelmateriaal), dus timing-aanvallen zijn niet van toepassing: AES-GCM en AES-KW controleren zelf.
12. **Gedeelde modus** (B-01, #13): geen IndexedDB, dus ook geen sleutelopslag. Deze spec is daar niet van toepassing.

## 8. Testgevallen

### 8.1 Eenheidstests (Vitest, Node 22, `fake-indexeddb`)

1. **Onleesbaar zonder sleutel** (acceptatiecriterium): bewaar een plan met een unieke markeertekst in elk veld via de versleutelde store; lees daarna de ruwe IndexedDB (`binnenzak-<app>`) zonder wrapper: geen enkele markeertekst komt voor in documenten of back-ups, ook niet in base64.
2. Een record ontsleutelen met een andere DEK faalt; een record onder een ander id zetten (AAD) faalt.
3. Twee keer dezelfde tekst versleutelen geeft verschillende `iv` en `ct`.
4. De DEK in de sleutelopslag heeft `extractable: false`; `exportKey` faalt.
5. Twee gelijktijdige starts (twee wrappers op dezelfde fake-IndexedDB) gebruiken uiteindelijk **dezelfde** DEK (`add` + `ConstraintError`).
6. Migratie: een database van #11 met onversleutelde documenten en back-ups wordt bij de eerste start volledig versleuteld, in één transactie; `ConflictError` tijdens de migratie laat alles onveranderd en wordt opnieuw geprobeerd.
7. Een onversleuteld record na `encryptedV1` wordt een back-up en verschijnt niet als plan.
8. `sleutel-kwijt`: records zonder sleutelrecord geven die code.
9. Passkey (met een nep-`navigator.credentials` die een vaste PRF-uitvoer geeft): aanzetten versleutelt alles opnieuw met een nieuwe DEK (de oude DEK opent geen enkel record meer); de sleutelopslag bevat geen `CryptoKey` maar een omhulde DEK; ontgrendelen met dezelfde PRF-uitvoer werkt; met een andere PRF-uitvoer geeft het `passkey-past-niet`.
10. PRF ontbreekt (`prf.enabled` `false`, of `getClientCapabilities` zegt nee): `prf-niet-beschikbaar`, de toestand blijft laag 1, geen records gewijzigd.
11. Onderbreking bij het aanzetten van de passkey na elke stap (§3.3): na een nieuwe start opent de app de records altijd met één van de twee sleutels.
12. Passkey uitzetten: de sleutelopslag bevat weer een niet-exporteerbare `CryptoKey`, alle records openen.
13. Bestand: versleutelen en ontsleutelen met dezelfde zin geeft dezelfde envelop terug (inclusief onbekende velden en, volgens ADR-0012, `history`, `comments` en `lock`). Het resultaat valideert tegen het schema van §5.6 (Ajv, alleen in tests).
14. Verkeerde zin: `verkeerde-zin`. Een gewijzigd `app`, `schemaVersion`, `id`, `updatedAt` of `iterations`: ook een fout (AAD).
15. Iteraties 99.999 en 2.000.001 (B-36), en 2.000.000 wel aanvaard, een IV van 11 bytes, ongeldige base64, `alg` onbekend: de juiste code, **zonder** dat `deriveKey` aangeroepen wordt (spy).
16. Een zin met `é` als één teken en als `e` + combinerend accent opent hetzelfde bestand (NFC).
17. Volgens ADR-0012: een markeertekst in `history`, `comments` en `lock` komt niet leesbaar voor in het versleutelde bestand.
18. Geen enkele fout, log of diagnoserapport bevat de zin, een markeertekst, een salt, IV of `credentialId` (test op `console` en op de foutobjecten).
19. Fixture `packages/core/fixtures/geldig/versleuteld-pbkdf2.binnenzak` met een **bekende** zin uit de testcode: ontsleutelt naar een geldig v2-plan. Dat bewijst dat het formaat stabiel blijft tussen versies. De fixture wordt één keer gegenereerd met een script in `scripts/` en daarna nooit opnieuw.
20. De oude fixture `geldig/versleuteld.binnenzak` (§5.4) geeft `onbekende-versleuteling`, zonder `deriveKey` aan te roepen.
21. Schema: een versleutelde envelop met een niet-lege `history` of `comments`, of een `lock` die geen `null` is, is ongeldig (nieuwe fixture in `ongeldig/`).
22. Een lokaal record met een versleutelde envelop wordt een back-up en niet overschreven (`storageMigration`, code `versleuteld`).

### 8.2 E2E (Playwright)

- **Chromium:** een virtuele authenticator via CDP (`WebAuthn.addVirtualAuthenticator` met `hasPrf: true`, en apart `hasPrf: false`): aanzetten, herladen, ontgrendelscherm, ontgrendelen; en de melding `prf-niet-beschikbaar` met een werkende app.
- **Chromium en WebKit:** een plan exporteren met een zin, in een **nieuwe browsercontext** (ander "toestel") openen met de juiste zin (het plan verschijnt) en met een verkeerde zin (de melding van `verkeerde-zin`) (acceptatiecriterium).
- Toetsenbord: de dialogen voor de zin en het ontgrendelscherm zijn volledig bedienbaar; axe-check zonder fouten.

### 8.3 Manuele testmatrix (verplicht vóór een bredere uitrol, in #117)

Playwright kan geen echte Windows Hello, Touch ID of Face ID aansturen. Een mens test en vinkt af in [#117](https://github.com/TimVanOnckelen/binnenzak/issues/117) (B-37). Deze matrix blokkeert de merge van #12 niet meer, maar zonder ze gaat de versleuteling niet breder dan de pilot:

| Platform | Browser | Verwacht |
|---|---|---|
| Windows 11 (recent), Hello met pincode of gezicht | Chrome, Edge | Passkey aanzetten, herladen, ontgrendelen |
| Windows 10 | Chrome | Waarschijnlijk `prf-niet-beschikbaar`, app werkt in laag 1 |
| macOS 15+, Touch ID | Safari, Chrome | Passkey aanzetten, herladen, ontgrendelen |
| iOS/iPadOS 18+, Face ID of Touch ID | Safari | Idem |
| Firefox (recent), elk platform | Firefox | Noteren wat er gebeurt (PRF-ondersteuning verschilt) |

Bij elk: bestand exporteren met een zin en openen op een ander toestel uit de matrix.

## 9. Buiten scope

- Automatisch vergrendelen bij inactiviteit en de gedeelde modus (#13).
- Extra versleuteling in OneDrive, SharePoint of Drive (ADR-0004: standaard niet; de connectors komen in #21–#23).
- Argon2id (§4.4), een generator voor wachtwoordzinnen, meerdere passkeys per toestel, sleutelrotatie op een schema.
- Een sleutel van de organisatie (`kdf: null`, `keyRef`).
- Een versleutelde deelbare link (architectuur §6.4).
- De invulling van `lock`, `history` en `comments` zelf (#23, #24).

## 10. Open vragen voor een mens

Beslist op 2026-12-14 (PO): ADR-0012 aanvaard (B-24), alleen PBKDF2 in v1 (B-25), minstens 12 tekens (B-26).
Beslist op 2026-12-15 (PO): hoogstens 2.000.000 iteraties (B-36); de onafhankelijke security-review en de manuele testmatrix volgen na de pilot, vóór een bredere uitrol, in #117 (B-37).

Nog open:

1. **Wie leest de spec na** met security-ervaring (#117, B-37). De status blijft "Ontwerp" tot die review. **Restrisico dat de PO aanvaardt:** wat de reviewer na de pilot aan §2 of §5 wijzigt, raakt bestanden die de pilot al maakte. Een wijziging aan het formaat vraagt dan een nieuwe `alg`- of `kdf`-waarde, of een migratie. De oude bestanden moeten altijd blijven opengaan.
2. §1.2 punt 3: hoe goed beschermt een niet-exporteerbare `CryptoKey` in IndexedDB echt tegen een kopie van het volledige profiel, per browser? Dat is een vraag voor de reviewer, niet iets dat ik met zekerheid weet.
3. Wie voert de manuele testmatrix (§8.3) uit, en op welke toestellen? Dat hoort nu bij #117. Zonder Windows 11 met Hello en een Mac of iPhone met Touch ID of Face ID is het tweede acceptatiecriterium van #12 niet echt aangetoond. In #12 dekt alleen de virtuele authenticator in Chromium (§8.2) het af.

## 11. Bouwnotities (#12): afwijkingen en aanvullingen

Wat de bouw anders of preciezer deed dan hierboven, met de reden. **Na te lezen door de security-reviewer**, samen met de rest van deze spec. Een aanvaarde ADR is nergens aangepast.

1. **Waar `createEncryptedStore` staat** (§3.5 zegt `@binnenzak/core`): in `packages/connectors/src/encrypted.ts`. De wrapper implementeert `LocalStore` en gebruikt de fouten van de connectors; `@binnenzak/connectors` hangt al af van core, dus omgekeerd gaf een kring. De cryptografie zelf (`recordCrypto`, `keystore`, `passkey`, `fileCrypto`) staat wel in `packages/core/src/crypto/`.
2. **`dekId`** (aanvulling op §3.2 en §3.3): elk sleutelrecord krijgt een willekeurig `dekId` (UUID, geen sleutelmateriaal), en de meta `dekId` zegt met welke DEK de records versleuteld zijn.
   - Herstel na een onderbreking tussen stap 5 en 6: de app kiest het record waarvan het `dekId` gelijk is aan de meta, in plaats van "één record proberen te openen met `dek`". Dat werkt ook zonder records, en zonder te raden.
   - Elke schrijfactie met versleutelde tekst controleert in dezelfde transactie dat de meta `dekId` nog die van de eigen sleutel is (`metaEquals`). Waarom: zet tabblad A de passkey aan terwijl tabblad B openstaat, dan zou B anders met de oude DEK blijven schrijven, en is dat record na de wissel onleesbaar. Nu krijgt B een conflict en vraagt het te herladen.
   - Een `dek-nieuw` dat niet bij de meta hoort, laat de sleutelbron staan (een ander tabblad kan net in stap 4 of 5 zitten). Een volgende poging om aan te zetten ruimt het op. Restrisico: twee tabbladen die tegelijk de passkey aanzetten; stap 6 zet `dek-nieuw` dan terug als het verdween.
3. **Een onversleuteld record na `encryptedV1`** (§3.5): de wrapper verplaatst het versleuteld naar de back-ups (reden `onversleuteld`) en geeft daarna `NotFoundError`, niet `StorageError('Onversleuteld')`. Zo volgt de app het pad van een onleesbaar record van #11 (lege start, kopie gemeld), wat test 7 vraagt. Een `StorageError` zou de hele opslag onbruikbaar maken.
4. **Een record dat niet te ontsleutelen is** (andere sleutel, gewijzigd, ander id): code `sleutel-kwijt`. Het record wordt nooit verwijderd of overschreven. Een back-up die niet te ontsleutelen is, blijft zichtbaar (als ciphertext), zodat ze niet stil op het toestel achterblijft. Bij het herversleutelen (passkey aanzetten, eerste migratie) blijft zo'n back-up ongewijzigd staan en gaat het herversleutelen verder (review van #12): anders mislukt het aanzetten van de passkey voor altijd door één kopie die niemand kan openen. Een onleesbaar **document** blijft wel een fout (`sleutel-kwijt`), en dan verandert er niets.
5. **`replaceTexts`** vervangt de tekst van **alle** documenten en back-ups en weigert (ConflictError) bij elke afwijking: een etag, een document of back-up erbij of eraf. De etag blijft gelijk: de inhoud verandert niet, alleen de vorm.
6. **Nieuwe codes** naast §6: `zin-te-lang` (§4.2 noemt een maximum van 1024 tekens maar geen code) en `vergrendeld` (intern signaal voor het ontgrendelscherm).
7. **Leesgrens voor de salt:** hoogstens 1024 bytes (§5.1 zegt alleen "≥ 16 bytes").
8. **Base64:** het schema en `isValidEnvelope` gebruiken het eenvoudige patroon `^[A-Za-z0-9+/]*={0,2}$`. Een strenger patroon met geneste herhaling liep vast (stack overflow) op een payload van ±10 MB. De strenge controle (lengte, padding, canonieke vorm) doet `crypto/base64.ts` vóór het ontsleutelen.
9. **Ontsleutelen behoudt een BOM** in een record (`ignoreBOM`): de contractsuite van #11 vraagt een byte-gelijke back-up.
10. **Bestandsnaam bij een versleutelde export:** `gezinsplan-versleuteld.binnenzak`, niet de naam van het kind. De naam blijft zichtbaar naast de ciphertext (§1.2 punt 7).
11. **Bewaren na het versleutelen** gebeurt met een aparte klik: PBKDF2 duurt tot ±1 s, en de bestandskiezer vraagt een vers gebruikersgebaar.
12. **Tweede PRF-bevestiging** (§3.4): als `create` geen uitvoer geeft, vraagt de UI de `get` met een eigen knop, niet automatisch. Zonder nieuwe klik kan Safari de tweede vraag weigeren. Dat is niet geverifieerd op een echt toestel (§8.3).
13. **Wissen** ("Gegevens van dit toestel wissen" en "Opnieuw beginnen") wist eerst records, back-ups en meta, en daarna de sleutel (`dek` en `dek-nieuw`) en de DEK in het geheugen. Waarom de sleutel mee (review van #12): verwijderde records blijven als restant op schijf (§1.2 punt 4); zolang de sleutel bleef, waren die restanten te ontsleutelen. Een ander open tabblad met de oude DEK in het geheugen kan daarna niets meer schrijven: de meta `dekId` is weg, dus `metaEquals` geeft een conflict (punt 2). De volgende schrijfactie maakt een nieuwe DEK. Eerst de records, dan de sleutel: faalt het wissen halverwege, dan meldt de app "wissen mislukt" en zijn er nooit records zonder sleutel door een halve wis. Restrisico: een tabblad dat precies tijdens het wissen de eerste migratie van #11 doet, kan records schrijven met de sleutel die daarna verdwijnt; die geven dan `sleutel-kwijt` ("Opnieuw beginnen"). In de modus `shared` (#13) worden beide databases gewist. **Met de passkey aan** (tweede review van #12): het wissen neemt ook het passkey-record mee, dus de volgende schrijfactie maakt een DEK in modus `toestel` en een nieuw plan opent zonder passkey. Die laag mag niet stil wegvallen (ADR-0004, B-04). Daarom leest de app vóór het wissen de passkeys (`passkeyCredentialIds`): staat er een, of is dat niet te lezen, dan zegt de bevestiging dat ontgrendelen met een passkey uit gaat (`app.allesWissenMetPasskey`), en na het wissen blijft een melding staan met een knop om de passkey opnieuw aan te zetten (`app.gewistPasskeyUit`). "Opnieuw beginnen" bij `sleutel-kwijt` (een melding in de app) zegt het in `versleuteling.startOverConfirm`. "Opnieuw beginnen" op het ontgrendelscherm ("Passkey kwijt?", `forgetEverything`) zegt het in `versleuteling.unlockStartOverConfirm`; daar staat altijd een passkey aan. Na het wissen herlaadt die pagina; daarom zet `forgetEverything` de sessionStorage-vlag `binnenzak_gezinsplan_passkey_uit` (waarde `1`, geen inhoud, in de cookieverklaring), en toont de app na het herladen dezelfde melding `app.gewistPasskeyUit`. De app wist de vlag meteen bij het lezen. Kan sessionStorage niet geschreven worden, dan ontbreekt alleen die melding achteraf; de bevestiging vooraf zei het al. De passkey-modus behouden we bewust niet: een nieuwe omhulde DEK vraagt een bevestiging met de passkey, en na "Passkey kwijt?" is die er net niet. De oude passkey opent niets meer; de app meldt ze na een geslaagde wis aan de browser met `signalUnknownCredential` (`forgetPasskeyCredentials`, best effort, alleen lokaal). Kent de browser dat niet, dan blijft ze als wees in de sleutelhanger staan; de melding zegt hoe de gebruiker ze verwijdert. Restrisico: een ander tabblad dat net tussen het lezen en het wissen de passkey aanzet, krijgt de waarschuwing niet; zijn records verdwijnen met de wis.
14. **Axe** (§8.2) draait niet: er is geen axe-dependency en dit issue voegt er geen toe. De E2E-tests controleren het toetsenbord expliciet.
15. **WebKit** (§8.2) draait niet in de E2E-tests: de Playwright-config gebruikt bewust alleen de Chrome van het toestel (geen browserdownloads, ADR-0010). Safari zit in de manuele matrix (§8.3).
16. **Geen stille klare kopie, ook na herladen** (§4.1): of het plan uit een versleuteld bestand kwam, staat in de meta `encryptedOrigin` (het document-id, geen inhoud), in dezelfde transactie als het plan. Waarom: React-state alleen ging verloren bij herladen, een nieuw tabblad of een herstart, en dan schreef "Bewaren als bestand" (ook de back-upknop bij de passkey) het plan stil als klare tekst weg. Een gewoon geopend bestand, een nieuw plan of het voorbeeld zet de vlag uit. Kan de vlag bij de start niet gelezen worden, dan geldt het plan als versleuteld (fail-closed).
17. **Na de samenvoeging met main (2026-12-15):**
    - Een opmerking plaatsen, oplossen of verwijderen (#24) laat `encryptedOrigin` staan. Zonder die regel maakte de eerste opmerking van een plan uit een versleuteld bestand weer een gewoon plan, met een stille klare kopie als gevolg.
    - **Kopie zonder opmerkingen** (#24) is altijd klare tekst. Bij een plan uit een versleuteld bestand vraagt de app daarom eerst een expliciete bevestiging (zelfde tekst als "Toch onversleuteld bewaren").
    - Een versleutelde export telt als back-up voor de herinnering van #17 (B-03). Anders zou de herinnering blijven aandringen op een klare kopie.
    - Alle teksten van de versleuteling staan in `nl-BE.json` (sleutels `versleuteling.*`, #15/#83).
18. **Startscherm (#103) en ontgrendelen:** op main is het startscherm nog alleen de kernmodule `recent.ts`. De app toont het nog niet; dat volgt in #104. Nu staat het ontgrendelscherm (KeyGate) vóór de hele app. Een test toont dat de recente lijst leesbaar is in de toestand `vergrendeld`, zonder passkey. **Voor #104:** het startscherm moet vóór of naast het ontgrendelscherm komen (of `vergrendeld` tonen) en mag geen plan laden vóór het ontgrendelen. "Opnieuw beginnen" op het ontgrendelscherm (`forgetEverything`) wist sinds de review van #12 ook de recente lijst van deze app in `binnenzak-recent` (`RecentStore.clear`, alleen de records van `gezinsplan`). Best effort: mislukt dat, dan blijft het plan toch gewist en logt de app alleen een foutnaam; een dode verwijzing ruimt het startscherm later op. Restrisico: bestond `binnenzak-recent` nog niet, dan maakt het wissen een lege database aan (geen inhoud). "Gegevens van dit toestel wissen" wist de recente lijst nog niet; dat hoort bij #104, wanneer de app de lijst echt gebruikt.
19. **ArrayBuffer in de sleutelopslag:** het record wordt herkend aan de tag `[object ArrayBuffer]` in plaats van met `instanceof`. Een structured clone kan een buffer uit een andere realm teruggeven (gezien met fake-indexeddb onder jsdom). Even streng: SharedArrayBuffer en views blijven geweigerd, de lengte blijft exact.
20. **Onbekende envelopvelden bij een versleuteld bestand** (review van #12, **wijkt af van ADR-0012 punt 3 en ADR-0003 punt 5; aanvaard in [ADR-0016](../adr/0016-onbekende-envelopvelden-bij-versleuteld-bestand.md)**): `encryptEnvelope` zet onbekende velden mee in de ciphertext (veld `extra` van het binnenste object), nooit leesbaar ernaast. `decryptEnvelope` neemt van de buitenste envelop alleen de bekende velden over en laat onbekende weg. Waarom: een veld naast de ciphertext valt niet onder de AAD (§5.3), dus wie het bestand in handen heeft, kan er ongemerkt een veld bijzetten; na het openen zag dat er even betrouwbaar uit als de rest, en bij het volgende versleutelen ging het mee in de ciphertext. Onbekende velden uit de ciphertext komen wel terug, zonder ooit een bekend veld of `__proto__` te overschrijven. Test: `fileCrypto.test.ts` ("gemanipuleerde buitenste envelop").

## 12. Voor de DPIA (#32)

- **Waar staat wat:** het plan en de kopieën in IndexedDB `binnenzak-gezinsplan`, versleuteld met AES-GCM. De sleutel in `binnenzak-gezinsplan-sleutels`: als niet-exporteerbare `CryptoKey` (laag 1), of omhuld met een sleutel uit de passkey (laag 2). Onversleuteld blijven alleen ID's en vlaggen (`current`, `migratedFromLocalStorage`, `encryptedV1`, `dekId`, `encryptedOrigin`), de recordnaam `gezinsplan`, en de recente documenten (hieronder).
- **Recente documenten** (B-30, [`startscherm.md`](startscherm.md) §8): IndexedDB `binnenzak-recent`, **onversleuteld** (§3.5). Per app hoogstens 10 records met `id`, `v`, `app`, `kind`, `key` (een document-UUID) en `at` (tijdstip van laatst openen of aanmaken, op de milliseconde). Geen titel, bestandsnaam, namen of inhoud. Wel een gebruiksgegeven: wie het profiel kopieert, ziet wanneer op dit toestel met welk plan gewerkt werd (§1.2 punt 8). Alleen lokaal, nooit naar onze servers (ADR-0001); niet aangemaakt in de modus `shared` (B-01). Bewaartermijn en wissen: [`startscherm.md`](startscherm.md) §8. De DPO beoordeelt of dat aanvaardbaar is in de DPIA.
- **Gedeelde sleutels van de shell** (#106, #107, [`shell.md`](shell.md) §2.2 en §2.3), **onversleuteld** (§3.5: alleen vaste waarden en ID's):
  - `localStorage.binnenzak_thema`: `"licht"`, `"donker"` of `"systeem"`.
  - `localStorage.binnenzak_opslag`: `"toestel"` (later ook `"onedrive"` of `"sharepoint"`).
  - `localStorage.binnenzak_gebruik`: `"gratis"` of `"organisatie"`, de keuze op het kiesscherm van de shell (#107, [`shell.md`](shell.md) §3.3). Gezet bij de keuze "Gratis", of automatisch op `"gratis"` als er al plannen op het toestel staan (B-48).
  - `sessionStorage.binnenzak_open`: `{"app":"gezinsplan","key":"<document-UUID>"}`, gezet door de launcher en meteen verwijderd zodra de app ze leest.

  Elke lezer valideert tegen een allowlist (`packages/core/src/settings.ts`, `handoff.ts`); een andere waarde telt als niet gezet en wordt nooit gelogd. Geen titel, naam of inhoud. Niet geschreven in de modus `shared` (B-01). "Alles wissen op dit toestel" en "Gegevens van dit toestel wissen" halen ze weg. Ze staan in de cookieverklaring van Gezinsplan.
- **Cache van de service worker** (#108, ADR-0017, [`shell.md`](shell.md) §7): Cache Storage `binnenzak-shell-<buildId>`, **onversleuteld**. Bevat alleen eigen statische bestanden van de build (de pagina's, de gehashte JavaScript, CSS, lettertypes, afbeeldingen en iconen), dezelfde voor elke gebruiker. Nooit inhoud, een document, een API-antwoord, een token of iets met een querystring. Alleen in de modus `personal`; in `shared` is er geen worker en wist de start de cache (B-01). "Alles wissen op dit toestel" heft de worker op en wist de cache. ⏳ Of deze cache in de cookieverklaring van Gezinsplan moet staan, beslist de PO (vervolgissue, de tekst is UI).
- **Geen verwerking door binnenzak:** geen netwerkverkeer voor de versleuteling. WebAuthn praat met de authenticator van het toestel. Geen nieuwe dependency, geen nieuw domein, geen wijziging aan de CSP.
- **Passkey:** bevat geen naam of e-mail (vaste naam "Gezinsplan op dit toestel"). Een gesynchroniseerde passkey (iCloud, Google) staat bij die leverancier, onder het account van de gebruiker; de omhulde sleutel staat alleen op dit toestel.
- **Grenzen:** §1.2, in begrijpelijke taal ook in de privacyverklaring van de app ("Wat de versleuteling wel en niet doet").
- **Restanten op schijf** (§1.2 punt 4): klare tekst van vóór de update (#11) en de oude toestel-DEK met oude ciphertext kunnen in de browserbestanden blijven staan, ook na het aanzetten van de passkey of na wissen. De DPO beoordeelt of de aanbeveling (schijfversleuteling van het toestel, verplicht door de organisatie) volstaat.
- **Wachtwoordzin op een gedeeld toestel** (§4.2): de app vraagt de wachtwoordmanager de zin niet op te slaan, maar kan dat niet volledig verhinderen.
- **Geen herstel, geen escrow** (ADR-0004 alternatief D): verlies van de passkey, de browsergegevens of de wachtwoordzin is verlies van de gegevens. De back-upherinnering (B-03) blijft nodig.

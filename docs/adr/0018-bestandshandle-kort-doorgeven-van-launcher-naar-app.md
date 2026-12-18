# ADR-0018: De launcher geeft een geopend bestand eenmalig en kortstondig door aan de juiste app, via IndexedDB

- **Status:** Voorgesteld
- **Datum:** 2026-12-18
- **Beslissers:** Tim (product owner), nog te beslissen
- **Gerelateerd:** wijkt af van [ADR-0015](0015-bestandshandles-recente-documenten.md) (aanvaard), raakt [ADR-0001](0001-local-first-geen-inhoud-op-onze-servers.md), [ADR-0003](0003-bestandsformaat-binnenzak-envelop.md), [ADR-0004](0004-versleuteling-toestelsleutel-en-passkey.md), [ADR-0007](0007-gedeelde-toestellen-door-organisatie-opgelegd.md); B-01, B-13, B-20, B-30; spec [`launcher-bestand-openen.md`](../specs/launcher-bestand-openen.md); [#211](https://github.com/TimVanOnckelen/binnenzak/issues/211), #108, #179, #186, epic #195

## Context

B-20 zegt: één extensie `.binnenzak` voor alle apps, en het veld `app` in het bestand beslist welke app het opent. Issue #211 vraagt dat een dubbelklik op een `.binnenzak`-bestand (via de PWA-registratie `file_handlers`) het bestand opent in de juiste app: een Signaleringsplan-bestand in het Signaleringsplan, een Gezinsplan-bestand in Gezinsplan.

Hoe de browser dat aanbiedt:
- Het manifest kan per bestandstype maar **één** `action`-URL opgeven. Omdat alle apps dezelfde extensie en hetzelfde MIME-type hebben (B-20), kan het besturingssysteem niet kiezen op basis van de inhoud. Er is dus één ontvanger nodig die het veld `app` leest: de launcher op `/`.
- De launcher krijgt het bestand als `FileSystemFileHandle` via `window.launchQueue`. Die handle leeft in het geheugen van de pagina.
- Elke app is een aparte pagina (`/gezinsplan/`, `/signaleringsplan/`, shell.md §1.1). Navigeren naar de app wist het geheugen van de launcher, en dus de handle.

Om de handle over die navigatie te krijgen, moet hij ergens tijdelijk staan. Het enige wat een handle kan bewaren, is een structured clone in IndexedDB (of in de sessiegeschiedenis). In die opslag staat de **bestandsnaam leesbaar** (`handle.name`), vaak de naam van een kind of gezin (B-22).

ADR-0015 (aanvaard) beslist: "We bewaren in v1 geen bestandshandles, **in geen enkele opslag**. Een handle blijft alleen in het geheugen van het tabblad." Het issue vraagt letterlijk een overdracht "via `binnenzak-recent`". Dat botst met ADR-0015. Deze ADR legt de afwijking voor; ADR-0015 zelf blijft ongewijzigd.

Krachten:
- Gemak voor begeleiders: een bestand uit een mail of van de schijf dubbelklikken is wat ze gewoon zijn.
- ADR-0004: alle lokale opslag is versleuteld; een handle kan niet versleuteld worden.
- ADR-0007: in de modus `shared` mag niets in blijvende opslag, ook niet even.
- B-13: één ontwikkelaar, geen ingewikkelde constructies.
- `file_handlers` werkt alleen in een geïnstalleerde PWA op Chromium voor desktop (Chrome, Edge op Windows, macOS, ChromeOS). Safari, iOS en Firefox kennen het niet (B-06); daar verandert niets.

## Beslissing

Voorstel:

1. Het manifest registreert `.binnenzak` met één `file_handlers`-regel met `action: "/"` (de launcher) en `launch_handler.client_mode: "navigate-new"`.
2. De launcher leest uit het bestand **alleen** het veld `app`, zoekt het op in de vaste registry (`apps/shell/src/apps.ts`) en navigeert naar het pad uit de registry. Een onbekende of niet-beschikbare app: geen navigatie, een vaste melding zonder inhoud (`andere-app`).
3. **Alleen in de modus `personal`** geeft de launcher de handle door via een **aparte** IndexedDB-database `binnenzak-overdracht`: één record `{ id, v, app, handle, at }`, met in `sessionStorage.binnenzak_bestand` alleen `{ app, key }` (een UUID). De app leest het record **één keer**, verwijdert het in dezelfde transactie en gebruikt het alleen als het jonger is dan **60 seconden**. Daarna leeft de handle alleen nog in het geheugen, zoals bij #11.
4. Elke start van de launcher en van elke app met opslag verwijdert verlopen records. `wipeOrigin` wist de database mee (`ORIGIN_DATABASES`).
5. **In de modus `shared`** wordt niets bewaard, ook niet even (ADR-0007): de launcher zegt bij welke app het bestand hoort en biedt een knop naar die app; de gebruiker opent het bestand daar met "Openen".
6. De uitzondering geldt alleen voor deze overdracht. Recente documenten blijven zonder handle (ADR-0015 blijft gelden voor B-30; `kind: 'file'` blijft gereserveerd).

## Overwogen alternatieven

### A. Geen opslag: de launcher opent de app in een tweede venster en geeft de handle met `postMessage`
- Voordelen: respecteert ADR-0015 volledig; de handle raakt nooit een opslag.
- Nadelen: `window.open` zonder klik wordt geblokkeerd, dus de gebruiker moet eerst op een knop klikken; daarna staan er twee vensters (launcher en app), en of een PWA-venster dat de browser opende zichzelf mag sluiten, is niet zeker. Een handdruk tussen twee vensters (klaar-bericht, nonce, time-out) is meer code en meer foutpaden dan een record lezen.
- Waarom niet: fragiel en verwarrend voor de gebruiker, en moeilijk betrouwbaar te testen (B-13). Wel de beste terugvaloptie als de PO elke opslag van een handle weigert.

### B. De handle in de staat van de sessiegeschiedenis (`navigation.navigate(url, { state })`)
- Voordelen: geen eigen database; één navigatie.
- Nadelen: de staat hoort bij de geschiedenis van het tabblad en kan door "Tabbladen herstellen" op schijf geschreven worden, buiten `wipeOrigin` om. Niet te wissen, niet te testen, en het gedrag met een handle is niet gedocumenteerd.
- Waarom niet: een slechtere vorm van opslag dan IndexedDB, die we niet onder controle hebben.

### C. Elke app een eigen `file_handlers`-regel (of een eigen manifest)
- Voordelen: geen overdracht nodig; de app krijgt de handle zelf.
- Nadelen: alle apps hebben dezelfde extensie (B-20), dus het besturingssysteem vraagt de gebruiker welke app, of kiest er één. Dat is net niet "op basis van het veld `app`". Eigen manifesten breken ook "één installatie voor de suite" (shell.md §1.4).
- Waarom niet: lost het probleem van het issue niet op en botst met B-20.

### D. De launcher leest de inhoud en geeft de tekst door via `sessionStorage`
- Voordelen: geen handle.
- Nadelen: de volledige inhoud, onversleuteld, in de opslag van de browser. Veel erger dan een bestandsnaam (ADR-0004). Terugschrijven naar het bestand kan dan ook niet meer.
- Waarom niet: botst met ADR-0004 en shell.md §2.2 regel 1.

### E. Niets bouwen (status quo)
- Voordelen: geen afwijking, geen werk.
- Nadelen: een dubbelklik op een `.binnenzak`-bestand doet niets; de gebruiker opent de app en kiest het bestand met "Openen". Een verkeerd bestand geeft al `andere-app`.
- Waarom niet: dan haalt #211 zijn acceptatiecriteria niet. Wel een eerlijke keuze als de PO het gemak de afwijking niet waard vindt.

### F. Zoals het issue het schrijft: de handle in `binnenzak-recent`
- Nadelen: die database is ontworpen als lijst zonder namen (B-30, startscherm.md §4.3) en wordt zonder versleuteling verantwoord met precies dat argument. Een store met handles erin zou die uitleg aan de DPO ondergraven, en een nieuwe store vraagt een versie-upgrade van een database die alle apps tegelijk open hebben.
- Waarom niet: een aparte, kortlevende database is eenvoudiger te wissen en te verantwoorden.

## Gevolgen

### Positief
- Dubbelklikken werkt zoals begeleiders verwachten, in Chromium op desktop, voor elke app, met terugschrijven naar hetzelfde bestand (de handle zit daarna in het geheugen van de app, zoals bij "Openen").
- De launcher toont en logt niets uit het bestand; de bestemming komt uit de registry, nooit uit het bestand (geen open redirect).
- ADR-0015 blijft gelden voor recente documenten.

### Negatief, en wat we aanvaarden
- In `personal` staat de bestandsnaam enkele seconden leesbaar en onversleuteld in IndexedDB. Crasht de browser tussen schrijven en lezen, dan blijft het record staan tot de volgende start van de launcher of een app (die verlopen records wist), of tot "Alles wissen". Dat is een uitzondering op ADR-0004 die in `versleuteling.md` §12 en in de DPIA (#32) moet staan.
- In `shared` werkt dubbelklikken maar half: de juiste app opent, het bestand kiest de gebruiker opnieuw.
- Een extra database op de origin.

### Wat dit vraagt in de bouw
- Spec `launcher-bestand-openen.md`: module in `@binnenzak/core`, `openHandle` in de bestandsconnector, consumer in de shell, lezer in elke app, manifest, tests.
- `binnenzak-overdracht` in `ORIGIN_DATABASES` en in de tabel van shell.md §2.2; `binnenzak_bestand` idem; cookieverklaring (`InfoDialog`); `versleuteling.md` §3.5 en §12.
- Wordt deze ADR **verworpen**, dan bouwt #211 alleen het gedrag van punt 5 (melding, knop naar de app) voor elke modus, of alternatief A als de PO dat expliciet kiest.

## Wanneer herzien?

- Als browsers een handle over een navigatie kunnen doorgeven zonder opslag, of de launcher zonder navigatie een app kan laden.
- Als ADR-0015 herzien wordt (bv. omdat handles toch bewaard worden voor recente documenten): dan vervalt de aparte database en volstaat die regeling.
- Als uit de pilot blijkt dat bijna niemand de PWA installeert (dan is `file_handlers` het werk niet waard).

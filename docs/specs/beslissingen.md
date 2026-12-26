# binnenzak: beslissingen

> Vastgelegd op 14 december 2026, op basis van de specs-quiz. Elke beslissing heeft een ID, zodat specs, issues en code ernaar kunnen verwijzen. Wijzig je een beslissing, schrap ze dan niet, maar zet ze op "vervangen door B-xx".

## Privacy en gegevens

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-01 | **Gedeelde toestellen: er blijft niets lokaal.** De organisatie stelt dat in (configuratie per organisatie of per toestel). De gebruiker kan het niet uitzetten. | Een modus "gedeeld toestel" in `@binnenzak/core`: geen IndexedDB-cache en het geheugen wordt gewist bij afmelden of inactiviteit. De sessie gebruikt `sessionStorage`, en MSAL bewaart de cache in de sessie, niet in `localStorage`. Configuratie via `config.json` van de organisatie of via een beleid in de licentietoken (`deviceMode: "shared"`). |
| B-02 | **binnenzak is een werkinstrument, geen dossier.** Het eindresultaat gaat als PDF naar het officiële cliëntdossier. | Bewaartermijnen, inzagerecht en archivering blijven bij het dossiersysteem van de voorziening. De PDF-export is een kernfunctie en moet "dossierwaardig" zijn: datum, versie, auteur(s) en paginanummers. |
| B-03 | **Met een organisatielicentie is cloudopslag (OneDrive/SharePoint) de standaard.** In de gratis versie werkt de gebruiker lokaal, en de app herinnert regelmatig aan een back-up. | Bij een licentie toont de opslagkeuze eerst de cloud. Lokaal kan alleen als de organisatie het toelaat. De gratis versie toont na 7 dagen zonder export een herinnering om een back-up te maken. |
| B-04 | **Versleuteling zonder drempel.** Standaard gebruikt de app een niet-exporteerbare toestelsleutel (WebCrypto), en de gebruiker merkt daar niets van. Wie extra beveiliging wil, ontgrendelt met een passkey (Windows Hello, Touch ID of Face ID via de PRF-extensie van WebAuthn). Een wachtwoordzin is er alleen voor losse bestanden die je doorstuurt. | Er is geen verplichte wachtwoordzin, wat de toegankelijkheid ten goede komt. Waar de PRF-extensie ontbreekt, valt de app terug op enkel de toestelsleutel. Dat moet in de documentatie: de toestelsleutel beschermt tegen het kopiëren van bestanden, niet tegen iemand die in hetzelfde browserprofiel zit. Daarvoor dient B-01. |
| B-05 | *(Aangescherpt door B-23.)* **Hosting bij een EU-provider** voor zowel de statische apps als de licentie-API. | We verlaten Vercel. Kandidaten zijn Scaleway, OVH en Bunny. De CSP-headers komen in de config van de gekozen host in plaats van in `vercel.json`. Uitgevoerd in #2: Vercel verlaten, headers via Edge Rules van Bunny ([`docs/hosting/bunny.md`](../hosting/bunny.md)). |

| B-23 | **Echt Europese leveranciers** (ADR-0010): een entiteit en hoofdzetel in de EU, geen toegang van buiten de EU, verwerking enkel in de EU (ook edge, CDN en logs), Europese subverwerkers, en een contract onder EU-recht. Alleen leveranciers zonder klantgegevens kunnen een gedocumenteerde uitzondering krijgen (GitHub, Anthropic). | [Leveranciersregister](leveranciers.md). Hosting: **Bunny.net gekozen** (2026-12-14), met de schriftelijke bevestiging van E2 en E3 als open actie. De uitzonderingen GitHub, Anthropic en npm zijn aanvaard. Domein en DNS bij **Vimexx** (NL). **Geen Cloudflare** (faalt op E1 en E2). **Vercel verlaten (#2):** de app gaat via CI naar de Storage Zone van Bunny, met de CSP en security-headers als Edge Rules en een controle van de live headers na elke deploy. De CSP staat ook als meta-tag in de build, als tweede laag. Deploy alleen vanaf `main`, en pas als de PO de repo-variabele `BUNNY_LIVEGANG_KLAAR` op `ja` zet nadat logging uit en routingfilter EU/EER aangetoond zijn (`bunny.md` §0). Logging van de Pull Zone **uit**, definitief (besluit PO 2026-12-14). De livegang wacht niet op de schriftelijke antwoorden van Bunny: die zijn een voorwaarde voor de DPIA (#32) en de licentie-API. Let's Encrypt (TLS) is een gedocumenteerde uitzondering. Vercel (project en alle deployments) verwijderd uiterlijk op 2026-12-31, als voorwaarde om #2 af te sluiten. Setup, Edge Rules, webserverlogs (DPIA) en rollback: [`docs/hosting/bunny.md`](../hosting/bunny.md). E1–E5 blijven ⏳ tot Bunny schriftelijk antwoordt (Q-03). |

## Gebruik en toestellen

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-06 | **Toestellen:** laptop met Edge/Chrome, Mac met Safari, iPad/tablet en smartphone. | Responsief ontwerp vanaf 360 px. Op Safari en iOS ontbreekt de File System Access API, dus lokaal werkt daar met IndexedDB plus download/upload. De mindmap moet met touch te bedienen zijn. Op smartphone ligt de nadruk op lezen en kleine aanvullingen. We testen in CI met Playwright op Chromium en WebKit. |
| B-07 | **Vlaanderen eerst, vertaalbaar.** | Vlaamse terminologie (jeugdhulp, VAPH). Alle teksten staan in vertaalbestanden (bv. `i18next` of `@lingui`), en datum- en getalnotatie volgt `nl-BE`. |
| B-08 | **Gebruikers in v1: enkel begeleiders.** Gezinnen krijgen een PDF of een leesversie. | Geen accounts voor gezinnen. De leesversie is een export, geen login. |
| B-09 | **Toegankelijkheid: WCAG 2.2 AA.** | Een axe-check in CI, alles bedienbaar met het toetsenbord (ook de mindmap) en de contrasttokens staan al op orde. |

## Business

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-10 | **De gratis lokale versie is gratis. Organisaties betalen.** | De gratis versie vraagt geen login en heeft geen cloud-connectors. |
| B-11 | **Een vast bedrag per voorziening, in staffels op basis van het aantal actieve gebruikers** (bv. tot 25, 100 en 500). | Het seat-mechanisme blijft, maar dient om te **tellen en te signaleren**, niet om per seat te factureren. Bij overschrijding van de staffel krijgt de beheerder een melding, en de factuur wordt pas bij de volgende verlenging aangepast. Niemand wordt geblokkeerd omdat de staffel vol is. Alleen een zware overschrijding (bv. +25%) leidt tot een gesprek. |
| B-12 | **Source-available onder de Functional Source License (FSL)**, die na 2 jaar automatisch Apache-2.0 of MIT wordt. | De code is publiek en kan door IT en de DPO worden geaudit. Een concurrerende dienst mag er niet mee gebouwd worden. Elke repo krijgt `LICENSE.md` (FSL-1.1-ALv2 of -MIT). Laat de licentie juridisch nakijken voor de publieke lancering. |
| B-13 | **Eén ontwikkelaar die naast een job bouwt.** | De scope blijft klein. Facturatie gebeurt manueel (factuur en overschrijving), zonder Mollie/Stripe in v1. Het beheerportaal blijft minimaal en staat zo veel mogelijk in Entra. We kiezen voor managed en serverless om onderhoud te vermijden. |
| B-14 | **Er is een pilotpartner, die Microsoft 365 gebruikt.** | De M365-connector en SSO komen eerst. Google volgt later. |

## Licentie en support

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-15 | **Verlopen licentie: 14 dagen gratieperiode, daarna alleen-lezen.** Plannen openen en exporteren blijft altijd mogelijk. | `@binnenzak/license` kent de states `active`, `grace` (14 dagen na het verlopen van de token of het abonnement) en `readonly`. De export werkt in elke state. |
| B-16 | **Support met een diagnoserapport zonder inhoud.** Daarnaast een FAQ en support via e-mail. | Een knop "Diagnose kopiëren" geeft de appversie, de browser, het opslagtype, de licentiestate en de laatste foutcodes, maar **nooit inhoud of namen**. Een test controleert dat het rapport geen velden uit het plan bevat. |

## Gezinsplan v1

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-17 | **De mindmap en de teksteditor blijven. De code-editor (DSL) verdwijnt uit de interface.** | De DSL-parser blijft eventueel alleen voor het importeren van oude plannen. `CodeEditor.tsx` verdwijnt uit de UI. |
| B-18 | **Vrije structuur plus sjablonen.** Een voorziening kan sjablonen kiezen of zelf maken. | Een sjabloon is zelf een `.binnenzak`-bestand (`kind: "template"`). De sjablonen van de organisatie staan in een SharePoint-map die de beheerder instelt. We leveren startsjablonen mee, bv. drie kolommen (zorgen, wat goed gaat, wat moet gebeuren). ~~en een signaleringsplan~~ Vervallen: het signaleringsplan wordt een eigen app (B-64). Laat het gebruik van merknamen van methodieken eerst nakijken. |

## Bestandsformaat

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-19 | **Eén JSON-bestand per document**, geen ZIP. Afbeeldingen zijn ingebed en verkleind, met een harde limiet van 10 MB. | Zie ADR-0003. Een latere `formatVersion` mag ZIP worden, met migratie. |
| B-20 | **Eén extensie voor alle apps: `.binnenzak`.** Het veld `app` bepaalt welke app het bestand opent. | MIME-type `application/vnd.binnenzak+json`, en een PWA-`file_handlers`-registratie. |
| B-21 | **Het bestandsformaat is een open spec** (CC BY 4.0), los van de FSL-licentie van de code. | Organisaties kunnen hun gegevens altijd zonder ons lezen. |
| B-22 | **Geen automatische leesbare kopie** naast het bestand. De PDF is een bewuste export. Als optie voor de organisatie kan de app metadatakolommen in SharePoint invullen (app, titel, laatst gewijzigd). | Één bron van waarheid. De metadata is opt-in, omdat een titel persoonsgegevens kan bevatten. |

## Koppeling met de ADR's

De beslissingen die de architectuur bepalen, hebben een ADR met context en alternatieven: zie [`docs/adr/`](../adr/README.md).

| ADR | Beslissingen |
|---|---|
| [0001 Local-first](../adr/0001-local-first-geen-inhoud-op-onze-servers.md) | Fundament. B-02, B-03, B-16 volgen hieruit |
| [0002 Connectors](../adr/0002-browser-praat-rechtstreeks-met-cloud-via-connectors.md) | B-03, B-06, B-14 |
| [0003 Bestandsformaat](../adr/0003-bestandsformaat-binnenzak-envelop.md) | B-18, B-19, B-20, B-21, B-22 |
| [0004 Versleuteling](../adr/0004-versleuteling-toestelsleutel-en-passkey.md) | B-04 |
| [0005 Licenties](../adr/0005-licenties-gescheiden-controlevlak-offline-jwt.md) | B-10, B-11, B-13, B-15 |
| [0006 Samenwerken](../adr/0006-samenwerken-asynchroon-via-organisatiecloud.md) | Architectuur §6.4 |
| [0007 Gedeelde toestellen](../adr/0007-gedeelde-toestellen-door-organisatie-opgelegd.md) | B-01 |
| [0008 EU-hosting](../adr/0008-hosting-bij-eu-provider.md) | B-05 (vervangen door 0010) |
| [0010 Europese leveranciers](../adr/0010-europese-leveranciers.md) | B-05, B-23 |
| [0009 FSL](../adr/0009-source-available-onder-fsl.md) | B-12 |
| [0015 Bestandshandles recente documenten](../adr/0015-bestandshandles-recente-documenten.md) | B-30 |

## Versleuteling

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-24 | **ADR-0012 aanvaard:** een versleuteld bestand versleutelt ook `history`, `comments` en `lock`. | Spec [`versleuteling.md`](versleuteling.md) §5: een binnenste object, met de leesbare envelopvelden als AAD. |
| B-25 | **Alleen PBKDF2-SHA256 (≥ 600.000 iteraties) in v1**, geen Argon2id. | Geen `'wasm-unsafe-eval'` in de CSP, geen nieuwe runtime-dependency. `kdf: "argon2id"` blijft gereserveerd. |
| B-26 | **De wachtwoordzin heeft minstens 12 tekens** (na NFC), zonder regels over hoofdletters of cijfers. | Toegankelijk, volgens NIST SP 800-63B. |


## Meldingen

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-27 | **Geautomatiseerde staffelmails via een aparte meldingsdienst** (ADR-0013). De licentie-API berekent de staffelstatus maar mailt niet. De meldingsdienst kent alleen de facturatiecontacten en aggregaten. | Een intern endpoint met aggregaten in de licentie-API (#20). Een meldingsdienst als nieuw issue. Mailprovider: Mailgun als voorkeur van de PO, maar enkel na een sluitende toets aan ADR-0010 (E2). Terugval: Scaleway TEM of Brevo. |
| B-28 | **Een seat komt vrij na 31 dagen zonder aanmelding** (`laatst actief < vandaag − 30`), zoals de code en spec §5.4. | De simulator (`docs/seats.html`) en de uitleg aan klanten worden aangepast aan de code (31 dagen). |
| B-29 | **Staffels `tot-25`, `tot-100` en `tot-500`** (grens 25, 100, 500 actieve gebruikers). **Zwaar overschreden vanaf +25%** (`actief × 4 ≥ grens × 5`, bv. 32 bij 25). Een onbekende staffel geeft de status `onbekend`, zonder mail. | Een vaste tabel in de licentie-API. De bedragen per staffel blijven open (Q-01). |

## Startscherm

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-30 | **Aanvaard door de PO (2026-12-15, PR #114):** recente documenten zijn lokale verwijzingen **zonder titel, bestandsnaam of inhoud** (alleen app, soort, een UUID en een tijdstip), hoogstens 10 per app, in een eigen IndexedDB-database `binnenzak-recent`. De titel leest de app bij het tonen uit het document zelf. In de modus `shared` wordt niets bewaard (B-01). Bestandshandles worden niet bewaard (ADR-0015, aanvaard). | Spec [`startscherm.md`](startscherm.md). Een module `recent.ts` in `@binnenzak/core`, zonder netwerk en zonder dependency. De lijst bevat geen inhoud en geen namen; het tijdstip is wel een beperkt gebruiksgegeven (spec §4.2). Ze wordt niet apart versleuteld met de toestelsleutel (ADR-0004). Die uitzondering staat in [`versleuteling.md`](versleuteling.md) §1.2, §3.5 en §12 (DPIA, #32). Een nieuw veld met persoonsgegevens vraagt wel versleuteling. |

## Website

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-31 | **De website binnenzak.be volgt richting B, "De binnenzak"** (gekozen door de PO op 2026-12-15 uit drie richtingen, [design-canvas](https://claude.ai/artifact/SAYY2WAWd6eTAfDday63B3)). De hero is een opengeslagen jas in `merk` met de voering in `voering` en een briefje in de zak, met de kop "Wat in je binnenzak zit, is van jou." Daarna volgen de app-familie met de vier voeringen, een vergelijking "Wie ziet wat?", een donker blok voor IT en DPO ("Nagaan in plaats van geloven"), de prijzen zonder bedragen en een voettekst. | Het design is richtinggevend, de spec (#110) beslist. Op de echte site gelden de regels van ADR-0014 (aanvaard) en #110: het lettertype wordt zelf gehost (het design laadt het via Google Fonts, dat mag alleen op het canvas), er zijn geen inline stijlen (één extern CSS-bestand met de tokens uit `@binnenzak/ui`) en de illustratie is een lokaal SVG-bestand. Elke belofte in de teksten krijgt een bron (#111). Apps die nog niet bestaan, krijgen geen verzonnen naam. |

## Quiz van 15 december 2026

Beslist door de PO in een quiz op 15 december 2026.

| ID | Beslissing | Gevolg voor de bouw |
|---|---|---|
| B-32 | **Hoogstens 3 lokale back-ups per toestel (over alle plannen heen); de oudste valt weg, en de app meldt dat.** (aangepast door de PO op 2026-12-15, eerst 'per plan') | #76, randgeval 4. Geen bewaartermijn in dagen. |
| B-33 | **Het audit-log van de licentie-API wordt 13 maanden bewaard** (een jaar terugkijken plus een maand marge). | `licentie-api.md` §5.3 en §11 punt 2. Zo opnemen in de DPIA (#32). |
| B-34 | **Een oude publieke sleutel van het licentietoken blijft 21 dagen in de JWKS** na een sleutelwissel. | `licentietoken.md`, open vraag 3. Dekt een toestel dat drie weken offline was. |
| B-35 | **Een plan-bestand groter dan 30 MB wordt geweigerd** (`te-groot`). | `bestandsformaat.md` §6. |
| B-36 | **Een versleuteld bestand mag hoogstens 2.000.000 PBKDF2-iteraties vragen.** Meer wordt geweigerd als ongeldig bestand. | `MAX_ITERATIONS` in de versleuteling (#12, PR #77). Een vervalst bestand laat de tab zo hoogstens enkele seconden hangen. Geen annuleerknop nodig. |
| B-37 | **De onafhankelijke security-review van de versleuteling volgt na de pilot**, vóór een bredere uitrol. De PO aanvaardt het risico dat de pilot draait met alleen de interne reviews (code, privacy, toegankelijkheid). | #12 kan gemerged worden. De review en de manuele passkey-tests op echte toestellen worden een apart issue. Geen bredere uitrol zonder die review. |
| B-38 | **Beheerders van een organisatie krijgen de app-rol `Binnenzak.Admin` in Entra.** binnenzak bewaart geen lijst met beheerders. | `licentie-api.md` §11 punt 1, architectuur §7.5. IT van de klant wijst de beheerders toe. |
| B-39 | **Wie nooit een geldig licentietoken had** (eerste start offline, of cache kapot en offline), **start in alleen-lezen.** | `licentietoken.md`, open vraag 1. Lezen en exporteren kan altijd (ADR-0007). |
| B-40 | **Een organisatiegebruiker in alleen-lezen mag zich afmelden en verder werken in de gratis lokale versie** (B-10). | `licentietoken.md`, open vraag 2. De app houdt dat niet tegen. |
| B-41 | **De organisatienaam en de facturatiegegevens staan niet in de licentiedatabase**, maar in de boekhouding en de meldingsdienst (ADR-0013). De licentiedatabase kent alleen pseudonieme tenant-ID's. | `licentie-api.md` §5.2 en §11 punt 5. |
| B-42 | **Geen bescherming tegen een teruggezette klok in v1.** | `licentietoken.md`, open vraag 4. Het gaat om de licentie, niet om de veiligheid van gegevens. |
| B-43 | **De OpenAPI-beschrijving staat in de publieke repo én op de API zelf** (`GET /openapi.yaml`). | `licentie-api.md` §11 punt 7. Een statisch antwoord zonder inhoud of authenticatie. Wel met dezelfde security headers en rate limiting als de rest van de API. Apart issue. |
| B-44 | **Wie alle gegevens van het toestel wist of op het ontgrendelscherm 'Opnieuw beginnen' kiest, verliest de passkey-modus.** Vooraf komt er een waarschuwing, achteraf een melding met een knop om de passkey opnieuw aan te zetten. Tot dan beschermt alleen de toestelsleutel een nieuw plan. | #12, spec `versleuteling.md` §11 punt 13. Geen PRF-bevestiging vóór het eerste schrijven. |
| B-45 | **Het leveranciersregister staat als statische pagina op binnenzak.be (zonder configuratiedetails), vóór de repo publiek is (#8).** | Beslissing PO, 2026-12-15. `apps/site/leveranciers.html`, spec website §2 en P8, P16. De pagina noemt elke leverancier uit `leveranciers.md`; een test bewaakt dat. Past P8 aan: de site belooft geen register "op aanvraag" of "met de broncode" meer. |
| B-46 | **Activiteit wordt niet gedeeld tussen tabbladen.** In de modus `shared` wist elk tabblad na zijn eigen inactiviteit; 'Ik werk verder' geldt alleen voor dat tabblad. | #76. Zo kan een vergeten tabblad van een vorige gebruiker niet openblijven doordat iemand anders in een ander tabblad werkt (ADR-0007, B-01). |
| B-47 | **Aanmelden op een toestel met gratis plannen wordt geblokkeerd** als de licentie de modus `shared` oplegt, tot de plannen als bestand bewaard zijn of de gebruiker bewust "Toch wissen" kiest. | Spec `shell.md` §3.4 en §11 (#105, #107). |
| B-48 | **Oude links:** staan er al gratis plannen op het toestel, dan slaat de shell het kiesscherm over en neemt "gratis" aan. | Spec `shell.md` §3 en §11 (#105, #106). |
| B-49 | **De tweede tegel in de launcher heet "Netwerkkaart (ecogram)"**, met de status `binnenkort`. | Spec `shell.md` §5 en §11 (#105, #106, #40). |
| B-50 | **Geen SPA-fallback onder `/gezinsplan/`:** een onbekend pad (bv. `/gezinsplan/iets`) geeft een 404, zoals `shell.md` §1.1. | #108: het acceptatiecriterium over diepe paden wordt "geeft een 404". |
| B-51 | **Oude links met `?sessie=` worden strikt doorgestuurd** van `/` naar `/gezinsplan/` op dezelfde origin, met de parameter ongewijzigd en gevalideerd; nooit naar een andere host (geen open redirect). | #108, `shell.md` §1. Test per voorbeeld. |
| B-52 | **WebKit-e2e in CI mag de browser downloaden van het CDN van Playwright (Microsoft)**, als gedocumenteerde uitzondering in het leveranciersregister: alleen CI, geen gebruikersgegevens. | #108, #31. `PLAYWRIGHT_WEBKIT` mag aan in CI. |
| B-53 | **De bewerkbare mindmap is een vrij werkvlak** (variant 2 op het [canvas](https://claude.ai/artifact/Ue5yU4twNWq3YbgA2y4QPz), gekozen door de PO op 2026-12-15): een rustig vlak met stippen, witte kaarten met een gekleurde bovenrand en een stippellijn die de rand van het afdrukblad toont. Kaarten versleep je vrij, met muis, pen, touch en de pijltjestoetsen. Een klik of Enter bewerkt de kaart in de kaart zelf. "Automatisch schikken" zet alle kaarten terug. | #129 (design, af), #130 tot #133. De afdruk blijft het witte blad met de zachte kleuren; het werkvlak is de bewerkweergave. |
| B-54 | **Aanvaard door de PO (2026-12-15, comment op PR #144, issue #130).** Uitwerking van B-53 in de spec [`mindmap-bewerken.md`](mindmap-bewerken.md): (1) **de versleepte positie wordt bewaard in het plan** (`x`/`y` op het onderdeel, in de payload, dus ook in de afdruk, op een ander toestel en versleuteld in de ciphertext); (2) **bewerken gebeurt in de bubble zelf** (titel en tekstblokken in de kaart, de rest via het kaartmenu; de documentweergave blijft); (3) **"Automatisch schikken" wist alle posities** als één undo-stap; (4) **geen slepen op smartphone** (< 600 px): daar wel bewerken in de bubble en verplaatsen met de verplaatsknoppen; (5) daarvoor gaat de payload naar **`schemaVersion` 3** (migratie 2 → 3 wist de oude, betekenisloze `x`/`y`), in plaats van een nieuw veld binnen versie 2; (6) **elke kaart krijgt een kaartmenu met een altijd zichtbare menuknop** in de kop, naast de sleepgreep (dat stond niet in het prototype). In dat menu staan de verplaatsknoppen en wat niet in de kaart zelf bewerkt wordt. Waarom altijd zichtbaar: op een smartphone is er geen greep, dus het menu is daar de enige manier om te verplaatsen, en zonder hover moet het alternatief voor slepen (WCAG 2.5.7) meteen te vinden zijn. De PO koos de altijd zichtbare menuknop en bevestigde: geen slepen op smartphone. | #130 tot #133. Geen nieuwe ADR: dit volgt ADR-0003 punt 4. Elk bestaand bestand opent één keer als gemigreerd en ongekoppeld; een oudere app opent een v3-plan alleen-lezen. De samenvoegregel voor posities staat in de body van #23, sectie "Uit #130: samenvoegen van posities" (spec §5). Toetsenbord, tabvolgorde, tikdoelen en focus: spec §6.4, §6.5, §7.1 en §7.2. |
| B-55 | **Aanvaard door de PO (2026-12-16, comment op PR #163, #157).** De weergaven Boom, Tabel, Kaarten en Levenswiel (#162) volgen de spec [`weergaven.md`](weergaven.md): alleen-lezen, alleen wat het plan bevat (B-18); een tekstblok heeft een label als het begint met een vet stuk dat op `:` eindigt (§2); het doel van een onderdeel is het eerste blok met label 'Doel' of 'Doelen', anders geen doel (§5.1). | #157 tot #161. Geen nieuw veld en geen nieuwe `schemaVersion` (ADR-0003); de modus `shared` volgt ADR-0007. Waar de gekozen weergave bewaard wordt, beslist #156. |
| B-56 | **De gekozen weergave (Mindmap, Boom, Tabel, Kaarten, Levenswiel) wordt in het plan zelf bewaard** (gekozen door de PO op 2026-12-16, #156). Ze reist mee met het bestand, naar een ander toestel en in de afdruk. | `schemaVersion` 4 met migratie (ADR-0003 punt 4), in de ciphertext bij een versleuteld bestand, recentste wint bij samenvoegen. Spec [`weergaven.md`](weergaven.md) §10; gebouwd in #158 (PR #164). |
| B-57 | **Auteurs in de dossier-PDF zijn alleen wie het plan bewerkte**; wie alleen opmerkingen plaatste, telt niet. Een naam die op een e-mailadres lijkt, komt nooit in de PDF (bevestigd door de PO op 2026-12-16). | Spec [`pdf-export.md`](pdf-export.md) §1; gebouwd in #28 (PR #150). |
| B-58 | **Het Signaleringsplan wordt de tweede binnenzak-app en komt al in de pilot** (gekozen door de PO op 2026-12-16, #170). De Netwerkkaart (#40) blijft in de launcher op `binnenkort` staan en wordt de derde app. | Epic #195. Past de pilotscope hieronder aan. B-49 blijft gelden: de Netwerkkaart blijft beloofd, alleen later. De launcher krijgt een tegel voor het Signaleringsplan (#186). |
| B-59 | **De app heet "Signaleringsplan"**, een algemene term uit de zorg. Het Driekolommenmodel gebruikt de merknaam "Signs of Safety" niet (zie B-18 en Q-04). | #170, #171. Geen verzonnen productnaam (B-31). |
| B-60 | **Licentie: één bundel binnenzak.** Eén licentie geeft toegang tot alle apps, zonder aparte aankoop of staffel per app. | #187, #33. De claim `apps` in het licentietoken bevat standaard elke app uit de bundel (ADR-0005, geen nieuwe claim). |
| B-61 | **Gedeelde code gaat eerst naar `packages/`**, voor het Signaleringsplan gebouwd wordt: opslag, versleuteling en ontgrendelen (#172), export en afdruk (#173), en het presentatiekader, startscherm, back-upherinnering en diagnose (#174). | Geen gekopieerde code tussen apps. De Netwerkkaart en een volgende app gebruiken dezelfde pakketten. |
| B-62 | **De fasen van een signaleringsplan zijn vrij in te stellen**: een nieuw plan heeft groen, oranje en rood; je kunt fasen toevoegen, hernoemen, herordenen en verwijderen (minstens één). Een kleur komt uit een vaste, toegankelijke reeks, met een patroon voor zwart-wit. | Spec #171 legt het maximum vast (voorstel 6) en hoe de afdruk dat aanpakt. Schema #175, samenvoegen #176, editor #180, afdruk #182. |
| B-63 | **De poster en de afdruk tonen standaard de voornaam en geen foto.** Een foto, de achternaam en contactgegevens komen er alleen bij na een keuze per afdruk, die niet bewaard wordt. | #182, #171. Een poster hangt in een leefgroep waar bezoekers en andere cliënten langskomen; zo opnemen in de DPIA (#32, #191). |
| B-64 | **Het startsjabloon "signaleringsplan" uit B-18 vervalt in Gezinsplan.** Een signaleringsplan maak je alleen nog in de eigen app. Het driekolommensjabloon uit B-18 blijft. | #185, #27. Eén manier om een signaleringsplan te maken, met de juiste afdruk. |
| B-65 | **Word:** het Signaleringsplan kan **exporteren naar .docx** (#192) en **een bestaand plan uit Word importeren** als voorstel (#193), allebei lokaal in de browser. Een **invoegtoepassing voor Word** komt pas na de pilot, eerst als ADR-voorstel (#194). | Een .docx is een klare kopie: dezelfde bevestiging als bij de PDF (ADR-0012). Een nieuwe bibliotheek voor .docx wordt in de PR gemotiveerd en lazy geladen. |
| B-66 | **Uitwerking van de spec Signaleringsplan, beslist door de PO in de quiz van 2026-12-16 (#171).** (1) Bij een conflict in een fase of bij de contactpersonen voegt de app nooit automatisch samen: een mens kiest. (2) Items krijgen beperkte opmaak (vet, cursief, één niveau opsomming), geen platte tekst. (3) De poster en de gewone afdruk tonen van een contactpersoon standaard de rol en "wanneer bellen"; de **dossier-PDF** toont standaard ook de naam, achternaam en het nummer, maar geen foto. (4) Een onversleuteld bestand krijgt de voornaam in de voorgestelde bestandsnaam. (5) **De gekozen weergave (bord of leesversie) wordt in het plan bewaard**, zoals B-56; de smartphone toont altijd de leesversie. (6) De Word-import herkent geen contactpersonen. (7) De SharePoint-kolom "app" mag ook bij een versleuteld bestand. (8) Onbekende velden in een sjabloon worden weggelaten, met een melding. | Spec [`signaleringsplan.md`](signaleringsplan.md) §13.1. Vult B-62, B-63 en B-65 aan. |
| B-67 | **Aanvaard door de PO (2026-12-17, comment op PR #197, #171).** Het Signaleringsplan volgt de spec [`signaleringsplan.md`](signaleringsplan.md). Voor de open vragen in §13.2 geldt het voorstel tot de PO anders beslist: `tel:`-links standaard alleen klikbaar op een touchtoestel (vraag 13), de Word-export volgt de standaard van de gewone afdruk (vraag 14), en het verhuizen van sanitizer en editor naar `packages/` wordt een eigen issue (vraag 15). De vragen 8 tot 10 zitten niet in v1. | #175 tot #193. Geen ADR aangepast. |
| B-68 | **Samenvoegen: fasen verwijderen, beslist door de PO op 2026-12-17 (chat, PR #204, #176).** (1) Bij "Fase verwijderen" blijft een item dat de andere kant naar een andere fase verplaatste, daar staan; het verdwijnt niet en krijgt geen eigen vraag. (2) Verwijdert elke kant een andere fase, zodat er geen fase zou overblijven, dan is dat geen fout maar een conflict "Welke fase blijft?", zonder voorselectie en zonder bulkkeuze (zoals B-66). De gekozen fase blijft met haar items zoals de bewarende kant ze had. (3) Een fase wordt alleen automatisch verwijderd (F2) als de andere kant niets aan die fase raakte; elk verschil met de basis telt, ook de volgorde, een item eruit gehaald, een onbekend veld of een contactpersoon die ernaar verwijst. | Spec [`signaleringsplan.md`](signaleringsplan.md) §4.5. #176, #23. Geen ADR aangepast. |
| B-69 | **GitHub Actions wordt ingeperkt om kosten te sparen** (beslist door de PO op 2026-12-18, nadat het Actions-budget op was). (1) Geen CI op een draft-PR: CI draait pas als de PR "ready for review" wordt, en daarna bij elke push op een niet-draft PR. (2) Geen tweede CI-run op `main` na de merge. (3) Geen CI voor een PR die alleen `docs/`, `.ideeen/` of Markdown raakt. (4) De deploy van de app draait alleen als de app, de packages, `hosting/`, `scripts/` of de dependencies veranderen. Tijdens het werken controleert de bouwer lokaal met `scripts/lokale-ci.sh`, dat dezelfde stappen draait als `ci.yml`. Zolang Actions geen budget heeft, mag een PR gemerged worden na een volledig groene lokale run. Een publieke repo krijgt Actions gratis; dat volgt pas na #8. | `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `scripts/lokale-ci.sh`, [`werkwijze.md`](../werkwijze.md). `deploy.yml` blijft vóór elke upload zelf de blokkerende controles draaien. |
| B-70 | **De editor van het Signaleringsplan volgt richting B, de matrix** (gekozen door de PO op 2026-12-18 uit drie richtingen op het [design-canvas](https://claude.ai/artifact/Ue5yU4twNWq3YbgA2y4QPz)): de fasen als rijen, de vier lijsten als kolommen plus 'Wie bellen', typen in de cel, slepen tussen cellen en fasen, en een app-balk met menu's in de huisstijl van Gezinsplan. Op een smal scherm klapt elke fase open tot een kaart. | #222. De weergaven `bord` en `leesversie` uit B-66 blijven voor afdruk, poster en schermlezers; de matrix is de bewerkweergave. Geen wijziging aan het bestandsformaat. |
| B-71 | **WebKit draait niet in CI** (beslist door de PO op 2026-12-18). `playwright install --with-deps webkit` haalt systeembibliotheken uit de Ubuntu-pakketbronnen, en die staan niet in het leveranciersregister (ADR-0010). Safari en iPad worden met de hand getest (checklist `docs/checklist-toegankelijkheid.md`, #189). Lokaal kan WebKit nog met `PLAYWRIGHT_WEBKIT=1`. | Vervangt het CI-deel van B-52. De WebKit-projecten blijven in de Playwright-configs. PR #155 (#31) wordt in die zin aangepast of gesloten. |
| B-72 | **De werkruimte van Gezinsplan toont één ding tegelijk** (gekozen door de PO op 2026-12-25): bovenaan schakel je tussen **Schrijven** (het plan, over de hele breedte) en **Bekijken** (het blad met weergave, papierformaat, schikken en zoomen). Ze staan niet meer naast elkaar. Overzicht of stap voor stap is een keuze binnen Schrijven en staat boven het document. Een plan opent altijd op Schrijven. Het verborgen blad blijft buiten beeld opgebouwd (inert en aria-hidden), want afdrukken en exporteren maken hun beeld uit die DOM. | Vervangt de knop "Voorbeeld vergroten". Afgewogen tegen: naast elkaar maar uitgedund, en een inklapbaar voorbeeld. Reden: de PO vond twee panelen op één scherm te druk. Geen ADR geraakt. |

## Scope van de pilot (eerste betaalde versie)

Prioriteit: **de pilot klaar krijgen met M365**. De tweede app, het Signaleringsplan, komt mee in de pilot (B-58, aangepast op 2026-12-16).

1. Fase 0: opruimen en de kern (`@binnenzak/core`, bestandsformaat, toestelsleutel en de modus "gedeeld toestel").
2. SSO met M365 en seats/staffeltelling (licentie-API, licentietoken, gratie en alleen-lezen).
3. Opslag in OneDrive (`Files.ReadWrite.AppFolder`).
4. Een gedeelde SharePoint-map (`Sites.Selected`) met eTag-conflictdetectie en een scherm om versies samen te voegen (laag 1 uit §6.4).
5. Sjablonen per voorziening.
6. Een dossierwaardige PDF-export, de toegankelijkheidscheck en het diagnoserapport.
7. De tweede app, het Signaleringsplan (B-58, epic #195).

**Bewust niet in de pilot:** Google, real-time samenwerken, Stripe/Mollie, een uitgebreid beheerportaal, de Netwerkkaart (derde app) en gezinsaccounts.

## Nog open

- **Q-01** De prijzen per staffel (bedragen) en de grenzen tussen de staffels.
- **Q-02** Wie in de pilotorganisatie de beheerder voor Entra is en wie de DPO. Plan het overleg met de DPO vroeg, met het DPIA-sjabloon.
- ~~**Q-03** De hostkeuze~~ Beslist: Bunny.net (B-23). Wat nog open is: de schriftelijke antwoorden van Bunny in het [leveranciersregister](leveranciers.md).
- **Q-04** Welke startsjablonen we meeleveren, en of we de namen van methodieken mogen gebruiken.
- **Q-05** De wettelijke status van een vzw onder de FSL-licentie: is intern gebruik door de voorziening volledig toegelaten? Laat dat nakijken.

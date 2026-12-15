# ADR-0014: De publieke website binnenzak.be is een aparte statische site, zonder analytics, onder dezelfde privacy guard

- **Status:** Aanvaard (door de PO op 2026-12-15, comment op PR #113)
- **Datum:** 2026-12-15
- **Beslissers:** Tim (product owner). Nog te beslissen.
- **Gerelateerd:** ADR-0001, ADR-0002, ADR-0007, ADR-0009, ADR-0010; B-05, B-12, B-13, B-23; architectuur §3, §5.4, §8, §10; [leveranciersregister](../specs/leveranciers.md); Q-01 (prijzen); idee "Een algemene start voor binnenzak, in drie lagen" (laag 3)

## Context

Wie vandaag `app.binnenzak.be` opent, belandt meteen in een leeg Gezinsplan. Begeleiders, IT-diensten en DPO's hebben geen plek om te lezen wat binnenzak is, waar de gegevens staan, welke documenten er zijn voor de DPIA (#32) en wat het kost. Het idee is een publieke website op `binnenzak.be`: statische pagina's, geen app.

Wat de architectuur nog niet regelt:
- **Er bestaat geen beslissing over een publieke website.** Architectuur §8 en de CSP gaan over de app op `app.binnenzak.be`. §8.2 laat "hooguit anonieme paginabezoeken zonder cookies" open. Voor een marketingsite is de verleiding van analytics, formulieren, embeds (video, kaarten), externe lettertypes en een chatwidget het grootst.
- **Nieuwe hostnaam bij de hosting.** Het register (Bunny.net, B-23) heeft Pull Zones voor `app.binnenzak.be` en (voorstel) `api.binnenzak.be`. `binnenzak.be` (apex) en `www.binnenzak.be` komen erbij. De uitzondering voor Let's Encrypt noemt alleen `app.binnenzak.be`.
- **Apex-domein.** Een CNAME op de apex kan niet volgens de DNS-standaard. Of Vimexx ALIAS/ANAME of CNAME-flattening ondersteunt, weten we niet. Zonder die optie zou DNS naar een andere leverancier moeten (bv. Bunny DNS), en dat is een wijziging in het register.
- **Origin-scheiding.** De app wist in de modus "gedeeld toestel" (ADR-0007) alles van haar origin, en de licentie-API laat per exacte origin CORS toe. Een site op dezelfde origin als de app zou die garanties vermengen.
- **Eén ontwikkelaar (B-13).** Een CMS, een static site generator met eigen ecosysteem of een tweede repo is onderhoud dat we willen vermijden.

## Beslissing

1. **De website is een aparte statische site op een eigen origin**, `https://binnenzak.be` (met `www` als redirect). Ze deelt geen origin met de app. Er is geen login, geen opslag in de browser (geen cookies, geen `localStorage`, geen IndexedDB) en geen service worker.
2. **Geen analytics, ook geen anonieme telling.** §8.2 laat dat open voor de app; voor de site kiezen we "helemaal weglaten". Komt er later toch een wens, dan vraagt dat een nieuwe ADR.
3. **Dezelfde privacy guard, nog strenger dan de app:**
   - CSP: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'`, plus dezelfde security-headers als de app (§8.1). Zonder JavaScript-behoefte mag `script-src` ook `'none'` zijn;
   - geen formulieren, geen embeds (video, kaarten, sociale media), geen externe lettertypes of afbeeldingen. Contact gaat via een `mailto:`-link;
   - de bestaande privacy-guard-check in CI (§8.6) draait ook op de bron en de build van de site.
4. **Hosting bij de bestaande leverancier (Bunny.net, B-23)** in een aparte Pull Zone met routingfilter EU/EER en logging uit, zoals de app. De headers komen als Edge Rules uit één bron in de repo, met dezelfde live controle na deploy. De PO breidt de uitzondering voor Let's Encrypt uit naar `binnenzak.be` en `www.binnenzak.be`.
5. **DNS:** eerst nagaan of Vimexx een apex-ALIAS of -flattening ondersteunt. Zo niet, dan komt er een aparte beslissing in het register (bv. Bunny DNS) vóór de livegang. Een redirect van de apex via een derde dienst kiezen we niet.
6. **In de monorepo, zonder nieuw framework:** `apps/site/` met handgeschreven HTML en CSS, of een Vite multi-page build met de bestaande tooling en tokens uit `@binnenzak/ui`. Geen CMS, geen nieuwe static site generator.
7. **Wat de site belooft, volgt de ADR's en de IT-handleiding letterlijk** ("wij verwerken geen inhoud", niet "wij verwerken niets", §10). Prijzen komen pas online als Q-01 beslist is.

## Overwogen alternatieven

### A. De site op dezelfde origin als de app (`app.binnenzak.be/` als website, apps onder paden)
- Voordelen: één Pull Zone, één certificaat, één deploy.
- Nadelen: de site deelt opslag, het wissen bij "gedeeld toestel" en de CSP met de app. Een fout op een marketingpagina raakt de origin met plannen. De launcher (§5.4) hoort op die plek.
- Waarom niet: de scheiding tussen "uitleg" en "werkinstrument" is goedkoop en maakt het verhaal voor de DPO eenvoudiger.

### B. Een gehoste sitebouwer of CMS (bv. Webflow, WordPress-hosting)
- Voordelen: snel, zonder code.
- Nadelen: bijna altijd niet-Europese leveranciers, trackers of externe lettertypes standaard aan, geen controle over de headers.
- Waarom niet: botst met ADR-0010 en met "afdwingbaar, niet alleen beloofd" (§3).

### C. Anonieme, cookieloze telling (bv. op basis van serverlogs)
- Voordelen: inzicht in bezoek.
- Nadelen: vraagt logging aan (terwijl die uit staat, B-23) of een extra dienst. Elke telling moet in de DPIA-uitleg.
- Waarom niet: weinig waarde voor één ontwikkelaar tegenover een zuiver verhaal "geen enkele telling".

### D. Geen website, alleen documentatie op GitHub
- Voordelen: nul werk.
- Nadelen: DPO's en begeleiders vinden het niet; GitHub is een uitzondering voor code, niet de plek voor klantcommunicatie.
- Waarom niet: de vraag naar uitleg en DPIA-documenten is echt.

## Gevolgen

### Positief
- Een DPO kan de site met dezelfde middelen nakijken als de app (headers, netwerktab), en vindt daar meteen geen enkel extern verzoek.
- De app-origin blijft alleen voor de app en de launcher.

### Negatief, en wat we aanvaarden
- Een extra Pull Zone, extra Edge Rules en een extra deploy om te onderhouden.
- Geen cijfers over bezoek.
- Mogelijk een DNS-wijziging voor de apex.

### Wat dit vraagt in de bouw
- `apps/site/`, een headersbestand voor de site naast `hosting/security-headers.json`, een deployjob en de live headercontrole.
- Rijen in het leveranciersregister (Pull Zone, domein, uitzondering Let's Encrypt, eventueel DNS).
- Een test die de build van de site controleert op externe URL's, `<form>`, `<iframe>` en inline stijlen of scripts.

## Wanneer herzien?

- Als we een contactformulier, nieuwsbrief of demo-aanvraag willen: dat is verwerking van persoonsgegevens en vraagt een nieuwe ADR en een leverancier volgens ADR-0010.
- Als de site zo groeit dat handgeschreven HTML niet meer houdbaar is.
- Als Vimexx en Bunny samen de apex niet binnen de EU-regels kunnen bedienen.

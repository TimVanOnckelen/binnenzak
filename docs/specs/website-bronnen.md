# Bronnen van de teksten op binnenzak.be

> Per pagina: welke zin of welk blok op welke bron steunt. Hoort bij [`website.md`](website.md) §3 (P1 tot P16). Een nieuwe belofte vraagt eerst een rij in §3.2 van die spec en hier. Geschreven bij [#111](https://github.com/TimVanOnckelen/binnenzak/issues/111). Kernregel: elke zin is vandaag waar; wat nog niet aantoonbaar is, staat voorwaardelijk ("we willen", "zodra", "de toets loopt nog").

## `/` (`index.html`)

| Zin of blok | Bron |
|---|---|
| "de inhoud van je plan verlaat je browser nooit richting onze servers" | P1, ADR-0001 |
| "Wij verwerken geen inhoud of dossiergegevens" | P2, architectuur §10 |
| Je plan staat op je toestel of in OneDrive of SharePoint van je organisatie | P3, ADR-0002, B-03 |
| Voor de licentie bewaren we alleen een code van je organisatie en een code per gebruiker, geen namen of e-mailadressen | P9, ADR-0005, B-41 |
| Voor de facturatie "zullen we" naam en facturatiecontact verwerken, apart van de licentie | P15, B-41, ADR-0013 |
| De lokale versie is gratis en vraagt geen account; organisaties betalen in prijsklassen naar het aantal actieve gebruikers | P10, B-10, P11, B-29 |
| Link naar `/leveranciers.html` | P8, B-45 |

## `/begeleiders.html`

| Zin of blok | Bron |
|---|---|
| Plan als mindmap, geen account, geen installatie | architectuur, B-10 |
| De inhoud verlaat je browser nooit richting onze servers | P1, ADR-0001 |
| Plan op je toestel of in OneDrive of SharePoint; "later volgt ook Google Drive" | P3, ADR-0002, B-03 |
| Gedeeld toestel: er blijft niets achter, de organisatie zet het aan | P5, ADR-0007, B-01 |

## `/privacy.html`

| Zin of blok | Bron |
|---|---|
| Inhoud verlaat je browser nooit richting onze servers; geen inhoud of dossiergegevens | P1, P2, ADR-0001, architectuur §10 |
| Licentie: een code van de organisatie en een code per gebruiker; een verwerkersovereenkomst (uitgelegd) wordt afgesloten voor de licentie live gaat | P9, ADR-0005, B-41, `leveranciers.md` (licentie-API pas live na volledige toets) |
| Facturatie en mails over de prijsklasse: verwerking start pas nadat de leverancier getoetst is; die is nog niet gekozen | P15, ADR-0013 punt 4, register |
| Geen analytics en trackers | P6, ADR-0001, ADR-0014 punt 2 |
| Bunny.net (Slovenië) levert de pagina's en ziet IP-adres, browser en pad | §3.3, architectuur §10 |
| "We zetten de logging uit, en de website gaat pas online als dat zo is"; operationele logs nog niet schriftelijk bevestigd | §3.3, B-23, `bunny.md` §10.0, Q-03 vraag 4 |
| Geen cookies, geen opslag, geen telling, geen formulieren; niets van een andere website | P6, ADR-0014 |
| Link naar `/leveranciers.html` | P8, B-45 |
| Mail: geen gegevens van cliënten | §3.3, §6.4 |

## `/it-en-dpo.html`

| Zin of blok | Bron |
|---|---|
| Je ziet in de netwerktab geen extern verzoek, behalve Microsoft en de licentie-API; nooit inhoud naar de API | P13, ADR-0014, architectuur §8.1 |
| Geen JavaScript, formulier of cookies op de site | P6, ADR-0014 |
| Broncode openbaar onder de FSL: voorwaardelijk, "zodra de juridische controle klaar is" | P12, ADR-0009, B-12, Q-05 |
| `binnenzak.be` en `app.binnenzak.be` zijn aparte adressen (origins) | ADR-0014 punt 1 |
| Content-Security-Policy en strikte headers | ADR-0014, `hosting/site-security-headers.json` |
| Microsoft 365: admin consent, groep, per site; handleiding op aanvraag, PDF "streven we na bij de pilot" | P4, ADR-0002 (de handleiding staat nog niet publiek) |
| Onze regel (ADR-0010): elke leverancier die gegevens verwerkt moet echt Europees zijn; "regel, geen bewering" | P8, ADR-0010 regel 1 en 2, B-23 |
| Bunny.net en Vimexx: gekozen voordat de toets af was, toets loopt nog; wat nog te bevestigen is | P7, P15, register (E1 tot E5 ⏳), Q-03 |
| Terugval Scaleway | register |
| Uitzonderingen GitHub, Anthropic, npm, Let's Encrypt | P8, register, ADR-0010 regel 3 |
| Mailbox, mails over de prijsklasse en boekhouding: nog niet gekozen; geen verwerker; start pas na toets; site live pas na toets van de mailprovider | P15, §6.4, ADR-0013 punt 4, `bunny.md` §10.0 |
| Licentie: codes, verwerkersovereenkomst vóór live; facturatie "zullen we" verwerken | P9, B-41 |
| Link naar `/leveranciers.html` | P8, B-45 |

## `/leveranciers.html`

| Zin of blok | Bron |
|---|---|
| De regel en de vijf punten E1 tot E5 in gewone taal | ADR-0010, register (criteria) |
| "Op dit moment geldt dat voor geen enkele leverancier" (getoetst) | register: geen rij met E1 tot E5 alle ✅ |
| Bunny.net, Vimexx (registrar en DNS): gekozen, toets loopt nog | register, rijen met ⏳; B-23 |
| Opslag in Duitsland, levering beperkt tot de EU/EER (ingesteld, nog niet geüpload) | register, tabel Configuratie (2026-12-14) |
| Scaleway: terugval | register |
| Mailgun, Scaleway Transactional Email, Brevo: kandidaten; Mailgun waarschijnlijk niet voldaan | register |
| Facturatie: nog te kiezen | register |
| Mailprovider van hallo@ nog niet getoetst; site live pas daarna | §6.4, `bunny.md` §10.0 |
| GitHub, Anthropic, Let's Encrypt, npm-registry: uitzondering, aanvaard 2026-12-14, herziening 2027-12 | register, tabel Gedocumenteerde uitzonderingen |
| Let's Encrypt voor `binnenzak.be` zelf: nog niet beslist | register, rij Pull Zone site, `bunny.md` §10.0 poort 2 |
| Cloudflare, Vercel: niet gekozen; Vercel weg uiterlijk 2026-12-31 | register, tabel Bewust niet gekozen |
| Microsoft 365 en Google Workspace: eigen keuze en contract van de klant | register, tabel Buiten scope |
| Geen configuratiedetails (sleutels, secrets, namen van zones, interne instellingen) | B-45; `inhoud.test.ts` weigert o.a. `BUNNY_`, `b-cdn.net` en `binnenzak-site` op de pagina |

## `/dpia.html`

| Zin of blok | Bron |
|---|---|
| De documenten staan nog niet online; ze komen zodra ze juridisch goedgekeurd zijn | spec §2, #32 |
| Contact via hallo@binnenzak.be | §6.4 (mailprovider getoetst vóór de livegang) |

## `/toegankelijkheid.html`

| Zin of blok | Bron |
|---|---|
| Doel WCAG 2.2 AA, axe-core in CI, toetsenbordbediening, leesweergave | B-09, #29, `apps/gezinsplan/e2e/toegankelijkheid.spec.ts` |
| De automatische controle (axe) draait in onze testomgeving (CI, bij GitHub), alleen met verzonnen voorbeeldgegevens; het controleprogramma stuurt zelf niets door | de CI-config (`.github/workflows/`, e2e met `@axe-core/playwright`, lokaal in de testbrowser); `leveranciers.md`, tabel Gedocumenteerde uitzonderingen (GitHub: alleen broncode en issues, geen klantdata), ADR-0010 regel 3 |
| De sluitknop van een melding is op touch minstens 44 x 44 px (geen open punt meer); een geweigerde afbeelding wordt aangekondigd en aan de knop gekoppeld; meldingen staan binnen een open venster met uitleg | `toegankelijkheid.spec.ts` (touch-meting op 390 px, geweigerde afbeelding), `InfoDialog.test.tsx`, WCAG 2.5.8, 3.3.1, 4.1.3 |
| Vakjargon uitgelegd in gewone taal (EN 301 549, WCAG, axe, Safari op iPhone en iPad, sneltoets) | `website.md` §3 (teksten in gewone taal) |
| Handmatige tests nog niet afgerond (NVDA, JAWS, VoiceOver, 200 % zoom, Safari op iPhone en iPad), dus "gedeeltelijk toegankelijk"; de sluitknop die als onderdeel van de melding wordt voorgelezen | #29 en zijn comments (open punten) |
| Contact via hallo@binnenzak.be | §6.4 |

## `/prijzen.html`

| Zin of blok | Bron |
|---|---|
| Lokale versie gratis, geen account | P10, B-10 |
| Organisaties betalen; drie prijsklassen tot 25, 100 en 500 actieve gebruikers | P10, P11, B-29 |
| Geen bedragen; offerte via mail | §3.5, Q-01, #33 |

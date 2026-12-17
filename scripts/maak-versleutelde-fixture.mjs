#!/usr/bin/env node
/*
 * Maakt een versleutelde fixture in packages/core/fixtures/geldig/ (spec versleuteling.md §8.1
 * test 19). EENMALIG per fixture: een fixture bewijst dat het formaat stabiel blijft tussen
 * versies, dus ze wordt nooit opnieuw gegenereerd. Het script weigert een bestaande fixture te
 * overschrijven.
 *
 * Waarom een aparte, kleine implementatie van §5 in plaats van fileCrypto.ts te importeren:
 * zo is de fixture ook een kruiscontrole. Als fileCrypto.ts een bestand van deze onafhankelijke
 * schrijver opent, volgen beide de spec, en niet alleen elkaar. Alleen WebCrypto van Node.
 *
 * Alleen fictieve gegevens: de payload komt uit een bestaande, onversleutelde fixture. De zin
 * staat ook in packages/core/src/crypto/fileCrypto.test.ts (FIXTURE_ZIN). De schemaVersion komt
 * uit de bron, zodat een fixture van de huidige versie niet migreert (#172).
 *
 * Gebruik:
 *   node scripts/maak-versleutelde-fixture.mjs
 *     (plan-v2 -> versleuteld-pbkdf2, de oorspronkelijke fixture van #12)
 *   node scripts/maak-versleutelde-fixture.mjs <bron> <doel> <id>
 *     (bron en doel relatief aan packages/core/fixtures/geldig/, bv.
 *      plan-v4.binnenzak versleuteld-v4.binnenzak 00000000-0000-4000-8000-000000000172)
 *   node scripts/maak-versleutelde-fixture.mjs --app signaleringsplan <bron> <doel> <id>
 *     (#175: bron en doel relatief aan packages/core/fixtures/signaleringsplan/geldig/)
 *
 * Wat elke versleutelde fixture meekrijgt (#175):
 * - `kind` komt uit de bron (een versleuteld sjabloon blijft een sjabloon). Zonder `kind` in de
 *   bron: `document`, zoals vroeger.
 * - Onbekende envelopvelden van de bron gaan in `extra` in de ciphertext (ADR-0016), nooit
 *   leesbaar ernaast. Een bron zonder onbekende velden (zoals plan-v2 en plan-v4) geeft dus
 *   hetzelfde bestand als vroeger: het pad van Gezinsplan verandert niet.
 * - De opmerking hangt aan het onderdeel van de persoon: `familyMember.id` (Gezinsplan) of
 *   `kop.id` (Signaleringsplan).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ZIN = 'binnenzak fixture zin één'
const ITERATIES = 600_000
// Een vaste lijst apps met hun vaste map: het script schrijft nooit buiten de fixtures.
const APPS = new Map([
  ['gezinsplan', '../packages/core/fixtures/geldig/'],
  ['signaleringsplan', '../packages/core/fixtures/signaleringsplan/geldig/'],
])
let args = process.argv.slice(2)
let app = 'gezinsplan'
if (args[0] === '--app') {
  app = args[1]
  args = args.slice(2)
}
if (!APPS.has(app)) {
  console.error(`Onbekende app. Kies uit: ${[...APPS.keys()].join(', ')}.`)
  process.exit(1)
}
const map = APPS.get(app)
const [bronNaam = 'plan-v2.binnenzak', doelNaam = 'versleuteld-pbkdf2.binnenzak', id = '00000000-0000-4000-8000-000000000090'] = args
// Alleen een bestandsnaam in de map van de app, geen pad.
for (const naam of [bronNaam, doelNaam]) {
  if (!/^[a-z0-9-]+\.binnenzak$/.test(naam)) {
    console.error(`Bron en doel zijn bestandsnamen in ${map.slice(3)} die eindigen op .binnenzak.`)
    process.exit(1)
  }
}
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
  console.error('Het id moet een UUID v4 zijn.')
  process.exit(1)
}
const bron = fileURLToPath(new URL(`${map}${bronNaam}`, import.meta.url))
const doel = fileURLToPath(new URL(`${map}${doelNaam}`, import.meta.url))

if (existsSync(doel)) {
  console.error('De fixture bestaat al en wordt nooit opnieuw gemaakt (spec versleuteling.md §8.1 test 19).')
  process.exit(1)
}

const plan = JSON.parse(readFileSync(bron, 'utf8'))
if (plan.app !== app) {
  console.error('De bron hoort bij een andere app.')
  process.exit(1)
}
if (plan.encryption) {
  console.error('De bron is al versleuteld.')
  process.exit(1)
}
const b64 = (bytes) => Buffer.from(bytes).toString('base64')
const utf8 = (s) => new TextEncoder().encode(s)

const BEKEND = new Set(['formatVersion', 'app', 'schemaVersion', 'kind', 'id', 'createdAt', 'updatedAt', 'lock', 'history', 'comments', 'encryption', 'payload'])
// Onbekende envelopvelden in de ciphertext (ADR-0016). Object.entries geeft ook een eigen sleutel
// `__proto__`; die laten we weg, zoals fileCrypto.ts.
const extra = Object.fromEntries(Object.entries(plan).filter(([k]) => !BEKEND.has(k) && k !== '__proto__'))
const nodeId = app === 'signaleringsplan' ? plan.payload.kop.id : plan.payload.familyMember.id

const env = {
  formatVersion: 1,
  app,
  schemaVersion: plan.schemaVersion,
  kind: plan.kind ?? 'document',
  id,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T11:30:00.000Z',
}
const binnen = {
  payload: plan.payload,
  history: [{ by: 'Fictieve begeleider', at: '2026-12-14T11:30:00.000Z', summary: 'Plan aangemaakt' }],
  comments: [{
    id: '00000000-0000-4000-8000-000000000091',
    nodeId,
    by: 'Fictieve begeleider',
    at: '2026-12-14T11:30:00.000Z',
    text: 'Fictieve opmerking',
    resolved: false,
  }],
  lock: null,
  ...(Object.keys(extra).length ? { extra } : {}),
}

const salt = crypto.getRandomValues(new Uint8Array(16))
const iv = crypto.getRandomValues(new Uint8Array(12))
const encryption = { alg: 'AES-GCM-256', kdf: 'PBKDF2-SHA256', params: { iterations: ITERATIES, salt: b64(salt) }, iv: b64(iv), keyRef: null }
const aad = utf8(JSON.stringify([
  'binnenzak-envelop', 1,
  env.formatVersion, env.app, env.schemaVersion, env.kind, env.id, env.createdAt, env.updatedAt,
  encryption.alg, encryption.kdf, ITERATIES, encryption.params.salt,
]))

const basis = await crypto.subtle.importKey('raw', utf8(ZIN.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
const sleutel = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIES },
  basis,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt'],
)
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, sleutel, utf8(JSON.stringify(binnen)))

const bestand = { ...env, lock: null, history: [], comments: [], encryption, payload: b64(new Uint8Array(ct)) }
writeFileSync(doel, `${JSON.stringify(bestand, null, 2)}\n`, { flag: 'wx' })
console.log('Fixture gemaakt.')

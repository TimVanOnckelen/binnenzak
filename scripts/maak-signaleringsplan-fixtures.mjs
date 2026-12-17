#!/usr/bin/env node
/*
 * Maakt de twee grote fixtures van Signaleringsplan (#175, spec signaleringsplan.md §11.1) in
 * packages/core/fixtures/signaleringsplan/geldig/:
 *   - lang.binnenzak: de editorlimiet. 6 fasen, 20 items per lijst van 300 zichtbare tekens
 *     (een deel met een opsomming van 5 punten en vette stukken), 20 contactpersonen.
 *   - twaalf-fasen.binnenzak: de schemalimiet, zoals na samenvoegen. 12 fasen, 40 items per
 *     lijst van exact 600 tekens HTML, 40 contactpersonen met elk 12 faseIds, elke tekst op zijn
 *     maximum (§3.4: ±1,4 MB in ASCII).
 *
 * EENMALIG, zoals maak-versleutelde-fixture.mjs: een fixture bewijst dat het formaat stabiel blijft
 * en wordt nooit opnieuw gemaakt. Het script weigert een bestaand bestand te overschrijven.
 * Deterministisch (geen random, vaste tijdstippen), zodat wie het opnieuw draait in een lege map
 * byte per byte hetzelfde krijgt. Alleen fictieve ASCII-tekst, geen namen.
 *
 * Gebruik: node scripts/maak-signaleringsplan-fixtures.mjs
 */
import { existsSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const map = new URL('../packages/core/fixtures/signaleringsplan/geldig/', import.meta.url)
const TONEN = ['groen', 'oranje', 'rood', 'blauw', 'paars', 'grijs']
const LIJSTEN = ['signalen', 'doen', 'nietDoen', 'triggers']
const leeg = (n) => Array.from({ length: n }, (_, i) => i)

const ids = (prefix) => {
  let n = 0
  return () => `${prefix}-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`
}

/** Fictieve ASCII-tekst van precies `n` tekens, met een volgnummer zodat elk item anders is. */
const vul = (n, nr) => `Fictief ${String(nr).padStart(5, '0')} `.concat('lorem ipsum dolor sit amet '.repeat(Math.ceil(n / 27))).slice(0, n)

const envelop = (id, payload) => ({
  formatVersion: 1,
  app: 'signaleringsplan',
  schemaVersion: 1,
  kind: 'document',
  id,
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T10:30:00.000Z',
  lock: null,
  history: [],
  comments: [],
  encryption: null,
  payload,
})

function lang() {
  const id = ids('5b000001')
  const envId = id()
  let nr = 0
  // 300 zichtbare tekens. Om het andere item: twee vette stukken en een opsomming van 5 punten.
  const item = () => {
    nr++
    if (nr % 2 === 0) return { id: id(), html: `<p>${vul(300, nr)}</p>` }
    const punten = leeg(5).map((i) => `<li><p>${vul(40, nr * 10 + i)}</p></li>`).join('')
    const html = `<p><strong>${vul(30, nr)}</strong> ${vul(28, nr)} <strong>${vul(40, nr)}</strong></p><ul>${punten}</ul>`
    return { id: id(), html }
  }
  const fasen = TONEN.map((toon, f) => ({
    id: id(),
    naam: vul(40, f),
    toon,
    omschrijving: vul(200, f),
    ...Object.fromEntries(LIJSTEN.map((l) => [l, leeg(20).map(item)])),
  }))
  const contacten = leeg(20).map((c) => ({
    id: id(),
    rol: vul(80, c),
    naam: vul(80, c + 100),
    telefoon: '+32 000 00 00 00',
    wanneer: vul(200, c),
    faseIds: fasen.slice(0, 1 + (c % 6)).map((f) => f.id),
  }))
  return envelop(envId, { kop: { id: id(), voornaam: vul(60, 1), achternaam: vul(80, 2), foto: null, opgesteldOp: '2026-12-16', evaluatieOp: '2027-06-16', opgesteldDoor: vul(120, 3) }, view: 'bord', fasen, contacten })
}

function twaalf() {
  const id = ids('5b000002')
  const envId = id()
  let nr = 0
  // Exact 600 tekens HTML: <p> + 593 + </p>.
  const item = () => ({ id: id(), html: `<p>${vul(593, ++nr)}</p>` })
  const fasen = leeg(12).map((f) => ({
    id: id(),
    naam: vul(40, f),
    toon: TONEN[f % 6],
    omschrijving: vul(200, f),
    ...Object.fromEntries(LIJSTEN.map((l) => [l, leeg(40).map(item)])),
  }))
  const contacten = leeg(40).map((c) => ({
    id: id(),
    rol: vul(80, c),
    naam: vul(80, c + 100),
    telefoon: '+32 000 00 00 00 00 00 00 0000',
    wanneer: vul(200, c),
    faseIds: fasen.map((f) => f.id),
  }))
  return envelop(envId, { kop: { id: id(), voornaam: vul(60, 1), achternaam: vul(80, 2), foto: null, opgesteldOp: '2026-12-16', evaluatieOp: '2027-06-16', opgesteldDoor: vul(120, 3) }, fasen, contacten })
}

for (const [naam, maak] of [['lang.binnenzak', lang], ['twaalf-fasen.binnenzak', twaalf]]) {
  const doel = fileURLToPath(new URL(naam, map))
  if (existsSync(doel)) {
    console.error(`${naam} bestaat al en wordt nooit opnieuw gemaakt.`)
    process.exitCode = 1
    continue
  }
  writeFileSync(doel, `${JSON.stringify(maak(), null, 2)}\n`, { flag: 'wx' })
  console.log(`${naam} gemaakt.`)
}

#!/usr/bin/env node
// Laat een rollback alleen toe naar een commit die ooit geslaagd gedeployd werd (#96, spec
// licentie-API §8.2).
//
//   node controleer-rollback-doel.mjs ids <deployments.json> <sha> [task]
//       schrijft de ID's van de passende deployment-records, één per regel (voor `gh api`);
//   node controleer-rollback-doel.mjs controleer <deployments.json> <sha> <map> [task]
//       leest <map>/statuses-<id>.json per record en stopt met ::error:: zonder geslaagde status.
//   [task] is standaard license-api-upload; alleen de record-test-job geeft license-api-recordtest.
//
// Waarom eigen records: de deployment die GitHub automatisch per environment-job maakt, draagt
// github.sha (de HEAD van main), ook bij een rollback naar een oudere commit. Die records zeggen
// dus niet welke code echt live stond. De workflow maakt daarom zelf een record met task =
// license-api-upload, en zet het pas na de smoketest op success.
//
// Waarom de commit in payload.commit staat en niet in ref/sha (review van #96): de environment
// license-api-production is beperkt tot de branch main. Een record met als ref een SHA valt niet
// onder die branchregel, en GitHub kan het dan weigeren (422) of niet als main herkennen. Het
// record krijgt daarom ref main (sha = de HEAD van main op dat moment, bij een rollback dus NIET
// de gedeployde commit) en de echt gedeployde commit in payload.commit. Alleen die telt.
//
// Waarom "eender welke status success" en niet "de laatste status": GitHub zet een oudere
// geslaagde deploy automatisch op inactive zodra een nieuwere slaagt. Precies die oudere deploys
// zijn de rollbackdoelen.
//
// Grens (eerlijk): wie schrijfrechten op de repo heeft, kan via de API een vals record met
// success aanmaken. Dat opent alleen een rollback naar een strikte voorouder van main
// (kies-commit.sh), dus gereviewde code: defense-in-depth, geen grens.
//
// Beide responsen zijn onbetrouwbare invoer. Een record telt alleen als sha, task en environment
// exact kloppen; een ID gaat alleen als positief geheel getal naar de shell.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const TASK = 'license-api-upload'
export const TEST_TASK = 'license-api-recordtest'
export const ENVIRONMENT = 'license-api-production'
export const REF = 'main'
const SHA = /^[0-9a-f]{40}$/
// Een vaste lijst: een testrecord mag nooit als rollbackdoel tellen, en een andere task (bv.
// "deploy", de automatische deployment van de job) zegt niets over wat er live stond.
const TASKS = new Set([TASK, TEST_TASK])

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const own = (obj, key) => (Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined)

/** De commit uit de payload, of undefined. GitHub geeft de payload als object of als JSON-string. */
function payloadCommit(d) {
  let payload = own(d, 'payload')
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload)
    } catch {
      return undefined
    }
  }
  if (!isObject(payload)) return undefined
  const commit = own(payload, 'commit')
  return typeof commit === 'string' && SHA.test(commit) ? commit : undefined
}

/** De ID's van de records voor exact deze commit, task, ref en environment. Gooit bij onleesbare invoer. */
export function kandidaatIds(deployments, sha, task = TASK) {
  if (typeof sha !== 'string' || !SHA.test(sha)) throw new Error('sha')
  if (!TASKS.has(task)) throw new Error('task')
  if (!Array.isArray(deployments)) throw new Error('deployments')
  const ids = []
  for (const d of deployments) {
    if (!isObject(d)) continue
    const id = own(d, 'id')
    if (!Number.isSafeInteger(id) || id <= 0) continue
    // De API filtert al op task en environment; we vertrouwen dat filter niet.
    if (own(d, 'task') !== task || own(d, 'environment') !== ENVIRONMENT || own(d, 'ref') !== REF) continue
    if (payloadCommit(d) !== sha) continue
    ids.push(id)
  }
  return [...new Set(ids)]
}

/** Geeft een lijst fouten terug; leeg = rollback toegelaten. Gooit nooit. */
export function controleerRollbackDoel(sha, deployments, statusesPerId, task = TASK) {
  let ids
  try {
    ids = kandidaatIds(deployments, sha, task)
  } catch {
    return ['de respons over de deployments is onleesbaar']
  }
  if (ids.length === 0) return ['er is geen deployment-record van de licentie-API voor deze commit: ze werd nooit gedeployd']
  if (!isObject(statusesPerId)) return ['de statussen van de deployments zijn onleesbaar']
  for (const id of ids) {
    const statuses = own(statusesPerId, String(id))
    if (!Array.isArray(statuses)) continue
    if (statuses.some((s) => isObject(s) && own(s, 'state') === 'success')) return []
  }
  return ['deze commit werd nooit geslaagd gedeployd (geen deployment-record met status success)']
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [modus, bestand, sha, ...rest] = process.argv.slice(2)
  const lees = (pad) => JSON.parse(readFileSync(pad, 'utf8'))
  if (modus === 'ids') {
    try {
      for (const id of kandidaatIds(lees(bestand), sha, rest[0] ?? TASK)) console.log(String(id))
    } catch {
      console.log('::error::Rollback gestopt: de respons over de deployments is onleesbaar.')
      process.exit(1)
    }
  } else if (modus === 'controleer') {
    const [map, task = TASK] = rest
    let fouten
    try {
      const deployments = lees(bestand)
      const statuses = {}
      for (const id of kandidaatIds(deployments, sha, task)) statuses[String(id)] = lees(join(map, `statuses-${id}.json`))
      fouten = controleerRollbackDoel(sha, deployments, statuses, task)
    } catch {
      fouten = ['de respons van de GitHub-API is onleesbaar']
    }
    for (const f of fouten) console.log(`::error::Rollback gestopt: ${f}. Kies een commit die eerder geslaagd live stond (README, Rollback).`)
    if (fouten.length === 0) console.log('Rollbackdoel: eerder geslaagd gedeployd.')
    process.exitCode = fouten.length === 0 ? 0 : 1
  } else {
    console.log('::error::Gebruik: controleer-rollback-doel.mjs ids|controleer ...')
    process.exit(2)
  }
}

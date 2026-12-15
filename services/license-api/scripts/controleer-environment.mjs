#!/usr/bin/env node
// Controleert dat de environment license-api-production alleen vanaf de branch main kan deployen
// (#96, spec licentie-API §8.1 en §8.2).
//
//   gh api repos/$REPO/environments/license-api-production > environment.json
//   gh api repos/$REPO/environments/license-api-production/deployment-branch-policies > policies.json
//   node controleer-environment.mjs environment.json policies.json
//
// Waarom: de deploysleutel van Bunny is een environment-secret. Wie de environment per vergissing
// openzet voor alle branches of voor "beschermde branches", geeft elke branch met een
// workflow_dispatch toegang tot die sleutel. Deze stap draait vóór elke stap die de sleutel ziet.
//
// Grens (eerlijk): dit is een tripwire tegen een verkeerde instelling, geen afdwingbare grens.
// De stap draait in de job die de environment al gekregen heeft, en een branch die via
// workflow_dispatch mag starten, kan deze stap uit haar eigen kopie van de workflow halen. De
// echte grens blijft de environmentregel zelf. Of de sleutel een environment-secret is en geen
// repo-secret, kan GITHUB_TOKEN niet lezen; dat blijft een manuele controle (README, Setup).
//
// Beide responsen zijn onbetrouwbare invoer: alles wat niet exact klopt, faalt. Foutmeldingen
// herhalen geen waarden uit de respons.

import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const own = (obj, key) => (Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined)

/** Geeft een lijst fouten terug; leeg = in orde. Gooit nooit. */
export function controleerEnvironment(environment, policies) {
  const fouten = []
  if (!isObject(environment)) return ['de respons over de environment is onleesbaar']
  const beleid = own(environment, 'deployment_branch_policy')
  if (!isObject(beleid)) {
    fouten.push('de environment heeft geen beperking op branches: elke branch kan deployen')
  } else {
    if (own(beleid, 'protected_branches') !== false) fouten.push('de environment staat open voor alle beschermde branches; alleen main mag')
    if (own(beleid, 'custom_branch_policies') !== true) fouten.push('de environment heeft geen eigen lijst van branches; alleen main mag')
  }

  if (!isObject(policies)) return [...fouten, 'de respons over de branch-policies is onleesbaar']
  const lijst = own(policies, 'branch_policies')
  const totaal = own(policies, 'total_count')
  if (!Array.isArray(lijst) || typeof totaal !== 'number' || totaal !== lijst.length) {
    // Ook een onvolledige pagina faalt: wat we niet gezien hebben, kan een extra branch zijn.
    return [...fouten, 'de lijst van branch-policies is onleesbaar of onvolledig']
  }
  if (lijst.length !== 1) {
    fouten.push(`de environment moet exact één branch-policy hebben (main), niet ${lijst.length}`)
  }
  for (const item of lijst) {
    // Exact 'main' als branch: een patroon (bv. '*' of 'main*') of een tag 'main' faalt.
    if (!isObject(item) || own(item, 'name') !== 'main' || own(item, 'type') !== 'branch') {
      fouten.push('een branch-policy is niet exact de branch main (type branch, zonder patroon)')
    }
  }
  return [...new Set(fouten)]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let fouten
  try {
    fouten = controleerEnvironment(JSON.parse(readFileSync(process.argv[2], 'utf8')), JSON.parse(readFileSync(process.argv[3], 'utf8')))
  } catch {
    fouten = ['de respons van de GitHub-API is onleesbaar']
  }
  for (const f of fouten) console.log(`::error::Environment license-api-production: ${f}. Deploy gestopt vóór de deploysleutel (README, Setup stap 5).`)
  if (fouten.length === 0) console.log('Environment license-api-production: alleen main.')
  process.exitCode = fouten.length === 0 ? 0 : 1
}

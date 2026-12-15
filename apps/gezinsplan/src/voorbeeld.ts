/*
 * Het voorbeeldplan (#104, B-18). Volledig verzonnen: geen echte naam, school, plaats of situatie.
 * Het zit in de build (de teksten in i18n/nl-BE.json), wordt nooit van een server gehaald en nooit
 * bewaard (zie `openExample` in usePlanStore). Elke aanroep geeft een nieuw plan met nieuwe id's.
 */
import { t } from './i18n'
import { COLORS } from './constants'
import { emptyPlan, newAspect } from './model'
import type { FamilyPlan, LifeAspect } from './types'

/** Een detail als "<strong>Doel:</strong> tekst". De teksten bevatten geen markup, enkel gewone tekst. */
const regel = (label: string, tekst: string) => `<strong>${label}</strong> ${tekst}`

export function voorbeeldPlan(): FamilyPlan {
  const plan = emptyPlan()
  plan.familyMember.name = t('voorbeeld.naam')

  const thuis = newAspect(t('voorbeeld.thuis.titel'), COLORS[0], [
    regel(t('voorbeeld.label.situatie'), t('voorbeeld.thuis.situatie')),
    regel(t('voorbeeld.label.doel'), t('voorbeeld.thuis.doel')),
    regel(t('voorbeeld.label.acties'), t('voorbeeld.thuis.acties')),
  ])
  thuis.subAspects = [
    newAspect(t('voorbeeld.ritme.titel'), COLORS[3], [
      regel(t('voorbeeld.label.situatie'), t('voorbeeld.ritme.situatie')),
      regel(t('voorbeeld.label.doel'), t('voorbeeld.ritme.doel')),
      regel(t('voorbeeld.label.acties'), t('voorbeeld.ritme.acties')),
    ]),
  ]

  const school = newAspect(t('voorbeeld.school.titel'), COLORS[1], [
    regel(t('voorbeeld.label.situatie'), t('voorbeeld.school.situatie')),
    regel(t('voorbeeld.label.doel'), t('voorbeeld.school.doel')),
    regel(t('voorbeeld.label.acties'), t('voorbeeld.school.acties')),
  ])
  school.subAspects = [
    newAspect(t('voorbeeld.huiswerk.titel'), COLORS[4], [
      regel(t('voorbeeld.label.situatie'), t('voorbeeld.huiswerk.situatie')),
      regel(t('voorbeeld.label.doel'), t('voorbeeld.huiswerk.doel')),
      regel(t('voorbeeld.label.acties'), t('voorbeeld.huiswerk.acties')),
    ]),
  ]

  const vrijeTijd = newAspect(t('voorbeeld.vrijetijd.titel'), COLORS[2], [
    regel(t('voorbeeld.label.situatie'), t('voorbeeld.vrijetijd.situatie')),
    regel(t('voorbeeld.label.doel'), t('voorbeeld.vrijetijd.doel')),
    regel(t('voorbeeld.label.acties'), t('voorbeeld.vrijetijd.acties')),
  ])

  const welzijn = newAspect(t('voorbeeld.welzijn.titel'), COLORS[6], [
    regel(t('voorbeeld.label.situatie'), t('voorbeeld.welzijn.situatie')),
    regel(t('voorbeeld.label.doel'), t('voorbeeld.welzijn.doel')),
    regel(t('voorbeeld.label.acties'), t('voorbeeld.welzijn.acties')),
  ])
  const slaap: LifeAspect = newAspect(t('voorbeeld.slaap.titel'), COLORS[5], [
    regel(t('voorbeeld.label.situatie'), t('voorbeeld.slaap.situatie')),
    regel(t('voorbeeld.label.doel'), t('voorbeeld.slaap.doel')),
    regel(t('voorbeeld.label.acties'), t('voorbeeld.slaap.acties')),
  ])
  welzijn.subAspects = [slaap]

  plan.aspects = [thuis, school, vrijeTijd, welzijn]
  return plan
}

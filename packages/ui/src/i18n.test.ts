import { describe, expect, it } from 'vitest'
import { createI18n } from './i18n'

// #106: de engine is gedeeld, de catalogus per app. Twee apps op dezelfde pagina (tests, later
// een gedeelde component) mogen elkaars taal of teksten niet zien.
describe('createI18n', () => {
  it('houdt de catalogus en de taal per instantie', () => {
    const a = createI18n({ x: 'A' })
    const b = createI18n({ x: 'B' })
    a.registerMessages('fr-BE', { x: 'A-fr' })
    a.setLocale('fr-BE')
    expect(a.t('x')).toBe('A-fr')
    expect(b.t('x')).toBe('B')
    expect(b.getLocale()).toBe('nl-BE')
    a.setLocale('nl-BE')
  })

  it('geeft voor een sleutel van Object.prototype de sleutel terug, nooit een functie', () => {
    const i = createI18n({})
    expect(i.t('constructor')).toBe('constructor')
    expect(i.t('__proto__')).toBe('__proto__')
    expect(i.allTranslations('toString')).toEqual([])
  })

  it('kiest meervoud en vult parameters in', () => {
    const i = createI18n({ n_one: '{n} ding', n_other: '{n} dingen' })
    expect(i.t('n', { n: 1 })).toBe('1 ding')
    expect(i.t('n', { n: 2 })).toBe('2 dingen')
  })
})

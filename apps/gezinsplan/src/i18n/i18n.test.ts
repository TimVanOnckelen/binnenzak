import { describe, expect, it } from 'vitest'
import { Linter } from 'eslint'
import tsParser from '@typescript-eslint/parser'
import nlBE from './nl-BE.json'
import { formatDate, formatNumber, formatTime, t } from './index'
import regel from '../../../../eslint-rules/geen-harde-teksten.js'

describe('t', () => {
  it('geeft de tekst en vult parameters in', () => {
    expect(t('melding.badgeFile', { naam: 'plan.binnenzak' })).toBe('Ook als bestand: plan.binnenzak')
  })
  it('kiest enkelvoud en meervoud', () => {
    expect(t('melding.recoveredMore', { n: 1 })).toBe(' Daarna volgt nog 1 kopie.')
    expect(t('melding.recoveredMore', { n: 3 })).toBe(' Daarna volgen nog 3 kopieën.')
  })
  it('geeft bij een onbekende sleutel de sleutel terug', () => {
    expect(t('bestaat.niet')).toBe('bestaat.niet')
  })
})

describe('notatie nl-BE', () => {
  it('toont een datum als 14/12/2026', () => {
    expect(formatDate(new Date(2026, 11, 14))).toBe('14/12/2026')
    expect(formatDate(new Date(2026, 0, 5))).toBe('05/01/2026')
  })
  it('toont een tijd met 24 uur', () => {
    expect(formatTime(new Date(2026, 11, 14, 9, 5))).toBe('09:05')
  })
  it('gebruikt de punt als duizendtal en de komma als decimaal', () => {
    expect(formatNumber(1234.5)).toBe('1.234,5')
  })
})

describe('vertaalbestand', () => {
  const bronnen = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

  it('bevat elke sleutel die in de code gebruikt wordt', () => {
    const sleutels = new Set(Object.keys(nlBE))
    const ontbrekend: string[] = []
    for (const [pad, bron] of Object.entries(bronnen)) {
      if (/\.test\.tsx?$/.test(pad)) continue
      for (const m of bron.matchAll(/\bt\('([\w.]+)'/g)) {
        const k = m[1]
        if (!sleutels.has(k) && !sleutels.has(`${k}_one`)) ontbrekend.push(k)
      }
    }
    expect(ontbrekend).toEqual([])
  })
})

describe('lint-regel geen-harde-teksten', () => {
  const lint = (code: string) => {
    const linter = new Linter()
    return linter.verify(
      code,
      [{
        files: ['**/*.tsx'],
        languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { b: { rules: { r: regel } } },
        rules: { 'b/r': 'error' },
      }],
      'x.tsx',
    )
  }
  it('meldt JSX-tekst en tekstattributen', () => {
    expect(lint('const a = <p>Hallo wereld</p>')).toHaveLength(1)
    expect(lint('const a = <button aria-label="Sluiten" />')).toHaveLength(1)
    expect(lint("notify('Bewaard')")).toHaveLength(1)
    expect(lint("const a = { label: 'Nieuw plan' }")).toHaveLength(1)
  })
  it('laat sleutels, symbolen en klassen toe', () => {
    expect(lint("const a = <p className=\"muted\">{t('x')} ×</p>")).toHaveLength(0)
  })
})

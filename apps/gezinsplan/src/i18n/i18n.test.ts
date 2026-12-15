import { describe, expect, it } from 'vitest'
import { Linter } from 'eslint'
import tsParser from '@typescript-eslint/parser'
import nlBE from './nl-BE.json'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach } from 'vitest'
import { formatDate, formatTime, registerMessages, setLocale, t, useLocale } from './index'
import { localizeQrAlts, planToDSL, qrAlt } from '../types/planDSL'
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
  it('meldt tekst in een ternary, in && en in {\'tekst\'}', () => {
    expect(lint("const a = <p>{ok ? 'Bewaard' : 'Niet bewaard'}</p>")).toHaveLength(1)
    expect(lint("const a = <p>{ok && 'Bewaard'}</p>")).toHaveLength(1)
    expect(lint("const a = <td>{'IndexedDB'}</td>")).toHaveLength(1)
    expect(lint("const a = <button aria-label={ok ? 'Sluiten' : 'Openen'} />")).toHaveLength(1)
  })
  it('meldt een variabele met tekst die in JSX gebruikt wordt', () => {
    expect(lint("const tekst = 'Hallo wereld'\nconst a = <p>{tekst}</p>")).toHaveLength(1)
    expect(lint("const tekst = ok ? 'Hallo' : 'Wereld'\nconst a = <p title={tekst} />")).toHaveLength(1)
    expect(lint("function C() { const titel = 'Nieuw plan'; return <p>{titel}</p> }")).toHaveLength(1)
  })
  it('laat variabelen zonder tekst en t() in een ternary toe', () => {
    expect(lint("const tekst = t('a')\nconst a = <p>{tekst}</p>")).toHaveLength(0)
    expect(lint("const a = <p>{ok ? t('a') : t('b')}</p>")).toHaveLength(0)
    expect(lint("const a = <p className={ok ? 'muted' : 'wide'}>{naam}</p>")).toHaveLength(0)
    expect(lint("const a = <p>{ok ? '×' : '·'}</p>")).toHaveLength(0)
  })
  it('laat sleutels, symbolen en klassen toe', () => {
    expect(lint("const a = <p className=\"muted\">{t('x')} ×</p>")).toHaveLength(0)
  })
})

describe('taalwissel zonder herladen', () => {
  afterEach(() => setLocale('nl-BE'))
  const pseudo = Object.fromEntries(Object.entries(nlBE).map(([k, v]) => [k, `[${String(v)}]`]))

  it('toont na setLocale de pseudotekst en valt terug op nl-BE', () => {
    registerMessages('fr-BE', { ...pseudo, 'melding.sessionRestart': undefined as unknown as string })
    expect(t('melding.badgeFile', { naam: 'x' })).toBe('Ook als bestand: x')
    setLocale('fr-BE')
    expect(t('melding.badgeFile', { naam: 'x' })).toBe('[Ook als bestand: {naam}]'.replace('{naam}', 'x'))
    expect(t('melding.sessionRestart')).toBe('Nieuwe sessie starten')
    setLocale('nl-BE')
    expect(t('melding.badgeFile', { naam: 'x' })).toBe('Ook als bestand: x')
  })

  it('tekent een component opnieuw bij een taalwissel', () => {
    registerMessages('fr-BE', pseudo)
    const Knop = () => {
      useLocale()
      return createElement('button', null, t('melding.sessionRestart'))
    }
    const container = document.createElement('div')
    const root = createRoot(container)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    act(() => root.render(createElement(Knop)))
    expect(container.textContent).toBe('Nieuwe sessie starten')
    act(() => setLocale('fr-BE'))
    expect(container.textContent).toBe('[Nieuwe sessie starten]')
    act(() => root.unmount())
  })

  it('zet het lang-attribuut van de pagina mee', () => {
    registerMessages('fr-BE', pseudo)
    setLocale('fr-BE')
    expect(document.documentElement.lang).toBe('fr-BE')
    setLocale('nl-BE')
    expect(document.documentElement.lang).toBe('nl-BE')
  })

  it('herkent een QR-code die in een andere taal gemaakt werd', () => {
    registerMessages('fr-BE', { ...pseudo, 'richText.qrAlt': 'Code QR : {tekst}' })
    setLocale('fr-BE')
    const alt = qrAlt('hallo')
    setLocale('nl-BE')
    const plan = {
      id: 'p', familyMember: { id: 'm', name: '' }, createdAt: new Date(), updatedAt: new Date(),
      aspects: [{ id: 'a', title: 'T', color: '#000', details: [{ id: 'd', content: `x<img src="data:image/png;base64,AAAA" alt="${alt}" />` }] }],
    } as unknown as Parameters<typeof planToDSL>[0]
    expect(planToDSL(plan)).toContain('[qr: hallo]')
  })

  it('bouwt de alt-tekst van een QR-code bij het tonen op in de actieve taal', () => {
    registerMessages('fr-BE', { ...pseudo, 'richText.qrAlt': 'Code QR : {tekst}' })
    const html = `<p>x</p><img src="data:image/png;base64,AAAA" alt="${qrAlt('hallo')}"><img src="data:image/png;base64,AAAA" alt="Een foto">`
    setLocale('fr-BE')
    const out = localizeQrAlts(html)
    setLocale('nl-BE')
    expect(out).toContain('alt="Code QR : hallo"')
    expect(out).toContain('alt="Een foto"')
    expect(localizeQrAlts('<p>zonder afbeelding</p>')).toBe('<p>zonder afbeelding</p>')
  })

  it('negeert een onbekende taal', () => {
    setLocale('xx-XX')
    expect(t('melding.sessionRestart')).toBe('Nieuwe sessie starten')
  })
})

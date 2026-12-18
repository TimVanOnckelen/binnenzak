import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'
import { resolve } from 'node:path'
import css from './app.css?raw'

/*
 * #189 (B-07, B-09): twee vangnetten die in CI meedraaien. De volledige axe-controle per scherm staat in
 * e2e/toegankelijkheid.spec.ts; hier de snelle controles zonder browser.
 */
// `npm test` draait vanuit de wortel van de repo; vanuit de workspace is het twee mappen hoger.
const wortel = resolve(process.cwd().replace(/[\\/]apps[\\/]signaleringsplan$/, '')) + '/'

describe('geen harde teksten in de componenten', () => {
  const lint = async (code: string) => {
    const eslint = new ESLint({ cwd: wortel })
    const [r] = await eslint.lintText(code, { filePath: `${wortel}apps/signaleringsplan/src/components/Voorbeeld.tsx` })
    return r!.messages.filter((m) => m.ruleId === 'binnenzak/geen-harde-teksten')
  }

  it('faalt op tekst in JSX en in een aria-label', async () => {
    expect(await lint('export const A = () => <button>Opslaan</button>')).not.toHaveLength(0)
    expect(await lint('export const B = () => <button aria-label="Sluiten dialoog">x</button>')).not.toHaveLength(0)
  })

  it('laat tekst uit t() toe', async () => {
    expect(await lint("import { t } from '../i18n'\nexport const C = () => <button>{t('app.sluiten')}</button>")).toHaveLength(0)
  })
})

describe('prefers-reduced-motion', () => {
  it('zet overgangen en animaties vrijwel uit en scrolt niet vloeiend', () => {
    const blok = /@media \(prefers-reduced-motion: reduce\)\s*\{([^}]*\{[^}]*\})\s*\}/.exec(css)?.[1] ?? ''
    expect(blok).toMatch(/transition-duration:\s*1ms !important/)
    expect(blok).toMatch(/animation-duration:\s*1ms !important/)
    expect(blok).toMatch(/scroll-behavior:\s*auto !important/)
  })

  it('kent buiten dat blok geen overgang langer dan 200 ms', () => {
    for (const m of css.matchAll(/(?:transition|animation)[^:]*:\s*[^;]*?([\d.]+)(m?s)\b/g)) {
      const ms = parseFloat(m[1]!) * (m[2] === 's' ? 1000 : 1)
      expect(ms, m[0]).toBeLessThanOrEqual(200)
    }
  })
})

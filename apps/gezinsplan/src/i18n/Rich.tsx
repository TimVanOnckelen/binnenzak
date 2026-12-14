import { Fragment, type ReactNode } from 'react'
import { t } from './index'

type Params = Record<string, string | number>

const TAGS = { strong: 'strong', em: 'em', code: 'code' } as const
const RE = /<(strong|em|code)>(.*?)<\/\1>/g

/**
 * Toont een vertaling met `<strong>`, `<em>` en `<code>` als opmaak, zodat een volledige zin
 * één sleutel blijft en een vertaler de woordvolgorde kan aanpassen. Placeholders (`{naam}`)
 * worden eerst ingevuld. Andere tags bestaan niet: de tekst komt nooit als HTML in de pagina.
 */
export function Rich({ id, params }: { id: string; params?: Params }) {
  const tekst = t(id, params)
  const delen: ReactNode[] = []
  let vorige = 0
  for (const m of tekst.matchAll(RE)) {
    const Tag = TAGS[m[1] as keyof typeof TAGS]
    delen.push(tekst.slice(vorige, m.index))
    delen.push(<Tag key={m.index}>{m[2]}</Tag>)
    vorige = m.index + m[0].length
  }
  delen.push(tekst.slice(vorige))
  return <Fragment>{delen}</Fragment>
}

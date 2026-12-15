import type { ComponentType, SVGAttributes } from 'react'

/**
 * Wikkel voor een decoratief pictogram. Het pictogram is verborgen voor schermlezers: de knop of
 * link eromheen draagt de naam (WCAG 1.1.1, 4.1.2). Het pictogram zelf (uit react-icons of een
 * eigen svg) blijft een prop, zodat het pakket geen icoonbibliotheek meebrengt.
 */
export function AppIcon({ icon: Icon, size = 16, ...rest }: { icon: ComponentType<SVGAttributes<SVGElement>>; size?: number } & SVGAttributes<SVGElement>) {
  return <Icon aria-hidden="true" focusable="false" width={size} height={size} {...rest} />
}

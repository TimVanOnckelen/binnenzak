import type { ButtonHTMLAttributes, Ref } from 'react'

export type ButtonVariant = 'default' | 'primary' | 'danger' | 'plain' | 'link' | 'link-muted' | 'icon' | 'bare'

const CLASS: Record<ButtonVariant, string> = {
  default: 'btn',
  primary: 'btn btn-ink',
  danger: 'btn btn-danger',
  plain: 'btn-plain',
  link: 'link-btn',
  'link-muted': 'link-btn muted',
  icon: 'icon-btn',
  /** Geen eigen stijl: de omgeving (tabbalk, menu, stepper) bepaalt het uiterlijk via `className`. */
  bare: '',
}

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: ButtonVariant
  /** Kleinere variant; alleen voor `icon` (bv. de sluitknop van een melding). */
  small?: boolean
  /** Zonder opvulling, om in een lopende zin te staan; voor `link` en `link-muted`. */
  inline?: boolean
  type?: 'button' | 'submit' | 'reset'
  /** React 19: ref als gewone prop, bv. om de focus naar de knop te zetten. */
  ref?: Ref<HTMLButtonElement>
}

/**
 * Knop uit het design system. Standaard type="button", zodat een knop in een formulier dat niet
 * per ongeluk verstuurt. Een `icon`-knop heeft altijd een aria-label nodig: er staat geen tekst in.
 */
export function Button({ variant = 'default', small, inline, type = 'button', className, ...rest }: ButtonProps) {
  const cls = [CLASS[variant], small && 'small', inline && 'inline', className].filter(Boolean).join(' ')
  return <button type={type} className={cls} {...rest} />
}

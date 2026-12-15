import type { InputHTMLAttributes, ReactNode } from 'react'

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** De zichtbare tekst; ze hoort bij het vakje (klikken op de tekst schakelt het vakje). */
  label: ReactNode
  /** Klasse voor het omhullende label. */
  labelClassName?: string
}

/** Selectievakje met zijn label eromheen, zodat tekst en vakje één tikdoel zijn (WCAG 1.3.1, 2.5.8). */
export function Checkbox({ label, labelClassName = 'check', className, ...rest }: CheckboxProps) {
  return (
    <label className={labelClassName}>
      <input {...rest} type="checkbox" className={className} />
      {label}
    </label>
  )
}

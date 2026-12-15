import { useId, type InputHTMLAttributes } from 'react'

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  /** Label alleen voor schermlezers (het veld heeft in de omgeving al een duidelijke plek). */
  labelHidden?: boolean
  /** Zonder de standaard veldstijl; de stijl komt dan van `className` (bv. een titel die als tekst oogt). */
  bare?: boolean
  /** Klasse voor de omhullende div. */
  wrapperClassName?: string
  hint?: string
  /** Foutmelding in woorden; samen met aria-invalid, niet alleen een rode rand (WCAG 1.4.1, 3.3.1). */
  error?: string
}

/** Tekstveld met een zichtbaar label, een optionele hint en foutmelding, correct gekoppeld aan het veld. */
export function TextField({ label, hint, error, className, labelHidden, bare, wrapperClassName, id: idProp, ...rest }: TextFieldProps) {
  const generated = useId()
  const id = idProp ?? generated
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className={['field', wrapperClassName].filter(Boolean).join(' ')}>
      <label className={labelHidden ? 'sr-only' : 'field-label'} htmlFor={id}>{label}</label>
      <input
        {...rest}
        id={id}
        className={[bare ? undefined : 'field-input', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {hint && <span className="field-hint" id={hintId}>{hint}</span>}
      {error && <span className="field-error" id={errorId}>{error}</span>}
    </div>
  )
}

import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import type { ComponentProps } from 'react'

import { m } from '../../../paraglide/messages'

interface TextFieldProps extends ComponentProps<typeof Input> {
  /** What the checkout finds it by. */
  name: string
  label: string
  optional?: boolean
  hint?: string
  error?: string
  /** Of the field with its label. */
  className?: string
}

export function TextField({
  name,
  label,
  optional,
  hint,
  error,
  className,
  ...input
}: TextFieldProps) {
  return (
    <Field invalid={error !== undefined} data-name={name} className={className}>
      <FieldLabel>
        {label} {optional && <Optional />}
      </FieldLabel>
      <Input {...input} />
      {hint && !error && <FieldDescription>{hint}</FieldDescription>}
      <FieldError match>{error}</FieldError>
    </Field>
  )
}

export const Optional = () => (
  <span className="font-normal text-muted-foreground">{m.optional()}</span>
)

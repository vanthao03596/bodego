import { Input as UiInput } from '@ui-sdk/react/input'
import type { ComponentProps } from 'react'

interface InputProps extends Omit<ComponentProps<typeof UiInput>, 'aria-invalid'> {
  /** For an input without a `Field` around it, such as one in a table. */
  invalid?: boolean
}

/** A bare text box. With a label or an error message, use `TextField`. */
export function Input({ invalid, ...props }: InputProps) {
  return <UiInput aria-invalid={invalid || undefined} {...props} />
}

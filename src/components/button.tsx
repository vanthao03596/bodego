import { Button as UiButton } from '@ui-sdk/react/button'
import type { ComponentProps } from 'react'

import { buttonLook } from './styles'
import type { ButtonStyleProps } from './styles'

type ButtonProps = ComponentProps<typeof UiButton> & ButtonStyleProps

/** Stays busy, and ignores more presses, while a promise that `onClick` returns is pending. */
export function Button({ variant, size, ...props }: ButtonProps) {
  return <UiButton {...buttonLook({ variant, size } as ButtonStyleProps)} {...props} />
}

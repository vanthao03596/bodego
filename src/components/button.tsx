import type { ComponentPropsWithRef } from 'react'

import { cn } from '../lib/utils'
import { buttonStyles } from './styles'
import type { ButtonStyleProps } from './styles'

type ButtonProps = ComponentPropsWithRef<'button'> & ButtonStyleProps

export function Button({ variant, size, className, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonStyles({ variant, size }), className)} {...props} />
  )
}

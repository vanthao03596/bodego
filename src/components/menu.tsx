import { MenuTrigger as UiMenuTrigger } from '@ui-sdk/react/menu'
import type { ComponentProps } from 'react'

import { buttonLook } from './styles'
import type { ButtonStyleProps } from './styles'

export {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from '@ui-sdk/react/menu'

/** The button that opens a menu, with the looks of `Button`. */
export function MenuTrigger({
  variant,
  size,
  ...props
}: ComponentProps<typeof UiMenuTrigger> & ButtonStyleProps) {
  return <UiMenuTrigger {...buttonLook({ variant, size } as ButtonStyleProps)} {...props} />
}

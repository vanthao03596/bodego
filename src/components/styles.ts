/*
 * Looks that ui-sdk's stylesheet has no variant for. Everything else about its
 * parts comes from the `--ui-*` tokens and the few rules in `src/styles.css`.
 */

const variants = {
  primary: { 'data-variant': 'solid' },
  secondary: {},
  ghost: { 'data-variant': 'ghost' },
  danger: { 'data-variant': 'destructive' },
}

const sizes = {
  sm: { 'data-size': 'sm' },
  md: {},
}

/**
 * `sm` is for buttons without a border, in a row of a table or a corner of a card. One with a border
 * is as high as the inputs and selects it stands beside.
 */
export type ButtonStyleProps =
  | { variant: 'ghost'; size?: keyof typeof sizes }
  | { variant?: Exclude<keyof typeof variants, 'ghost'>; size?: 'md' }

/** The attributes that `src/styles.css` and ui-sdk style a button by. */
export function buttonLook({ variant = 'secondary', size = 'md' }: ButtonStyleProps = {}) {
  return { ...variants[variant], ...sizes[size] }
}

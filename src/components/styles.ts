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

export interface ButtonStyleProps {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
}

/** The attributes that `src/styles.css` and ui-sdk style a button by. */
export function buttonLook({ variant = 'secondary', size = 'md' }: ButtonStyleProps) {
  return { ...variants[variant], ...sizes[size] }
}

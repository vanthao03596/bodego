import { Button as UiButton } from '@ui-sdk/react/button'
import { createLink } from '@tanstack/react-router'
import type { ComponentProps } from 'react'

const base =
  'inline-flex min-h-control items-center justify-center gap-2 rounded-button px-6 py-1.5 text-center text-base font-medium transition-[background-color,scale] duration-150 active:scale-[0.98] motion-reduce:active:scale-100'
const looks = {
  solid: `${base} h-auto border-0 bg-primary text-primary-foreground hover:bg-[color-mix(in_oklab,var(--ui-primary),black_12%)] disabled:bg-border disabled:text-muted-foreground data-disabled:bg-border data-disabled:text-muted-foreground data-disabled:opacity-100`,
  outline: `${base} h-auto border border-current bg-transparent text-foreground hover:bg-foreground/6`,
  /** For on top of the brand's color. */
  light: `${base} h-auto border-0 bg-background text-ink hover:bg-tile`,
}
type Look = keyof typeof looks

export const buttonLook = (look: Look = 'solid', extra = '') => `${looks[look]} ${extra}`

interface ButtonProps extends ComponentProps<typeof UiButton> {
  look?: Look
  className?: string
}

/** Busy, and deaf to more presses, while a promise that `onClick` returns is pending. */
export function Button({ look, className, ...props }: ButtonProps) {
  return <UiButton className={buttonLook(look, className)} {...props} />
}

interface AnchorProps extends ComponentProps<'a'> {
  look?: Look
}

function LookLink({ look, className, children, ...props }: AnchorProps) {
  return (
    <a className={buttonLook(look, className)} {...props}>
      {children}
    </a>
  )
}
export const ButtonLink = createLink(LookLink)

/** A square button or link with only an icon. */
export const iconLook =
  'inline-flex size-[44px] shrink-0 items-center justify-center rounded-button border-0 bg-transparent p-0 text-foreground transition-colors hover:bg-foreground/8 active:bg-foreground/15'

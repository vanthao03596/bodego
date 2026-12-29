import type { ReactNode } from 'react'

/** What a message has between `{#strong}` and `{/strong}`. */
export const strong = ({ children }: { children?: ReactNode }) => (
  <strong className="font-semibold">{children}</strong>
)

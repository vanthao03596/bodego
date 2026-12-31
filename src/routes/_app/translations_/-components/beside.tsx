import type { ReactNode } from 'react'

import { Button } from '../../../../components/button'
import { m } from '../../../../lib/text'

/** The original and its translation. */
export const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-4 lg:grid-cols-2">{children}</div>
)

export function Original({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1.5 text-sm">
      <p className="text-[0.8125rem] font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  )
}

/** Says that the original is another one now, for someone to look at the translation again. */
export function Outdated({
  text,
  disabled,
  onKeep,
}: {
  text: string
  disabled: boolean
  onKeep: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-warning">
      <p>{text}</p>
      {!disabled && <Button onClick={onKeep}>{m.translations_is_still_right()}</Button>}
    </div>
  )
}

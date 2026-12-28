import { useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from './button'
import { CloseIcon } from './icons'
import { Input } from './input'
import { Grip } from './sortable'
import { t } from '../lib/text'

/**
 * One of several values that can be renamed in place, put in order and taken out. It renames when
 * the box is left, so a half-typed name goes nowhere.
 */
export function ValueChip({
  value,
  before,
  movable,
  onRename,
  onRemove,
  onEnter,
}: {
  value: string
  /** Such as its color. */
  before?: ReactNode
  /** Inside a `Sortable`. */
  movable: boolean
  onRename: (next: string) => void
  onRemove: () => void
  onEnter: () => void
}) {
  const [draft, setDraft] = useState(value)
  const commit = () => {
    const next = draft.trim()
    if (next && next !== value) onRename(next)
    // If the name was taken nothing changed, and this puts the old one back.
    setDraft(value)
  }
  return (
    <span className="flex h-control max-w-full items-center rounded-md border border-input bg-surface">
      {movable && <Grip label={t('Kéo {name}', { name: value })} />}
      {before}
      <Input
        aria-label={t('Giá trị {name}', { name: value })}
        autoComplete="off"
        size={Math.max(draft.length, 2)}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          onEnter() // Leaving the box renames.
        }}
        className="[field-sizing:content] h-full w-auto max-w-48 min-w-0 border-transparent bg-transparent px-1 not-in-[:has(>button+input)]:pl-3"
      />
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('Bỏ {name}', { name: value })}
        onClick={onRemove}
        className="shrink-0"
      >
        <CloseIcon className="size-3.5" />
      </Button>
    </span>
  )
}

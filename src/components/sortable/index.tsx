import { Button as UiButton } from '@ui-sdk/react/button'
import { createParts } from '@ui-sdk/react/primitive'
import type { ReactNode } from 'react'

import { cn } from '../../lib/utils'
import { GripIcon } from '../icons'
import { buttonLook } from '../styles'
import { sortable } from './sortable'

const parts = createParts(sortable, { root: 'ul', item: 'li', grip: 'button', area: 'div' })

interface SortableProps<T> {
  label: string
  items: ReadonlyArray<T>
  itemKey: (item: T) => string
  itemLabel: (item: T) => string
  onReorder: (items: Array<T>) => void
  /** Items that wrap into rows. */
  grid?: boolean
  disabled?: boolean
  className?: string
  itemClassName?: string
  children: (item: T, index: number) => ReactNode
}

/** A list to put in order. Each item needs a `Grip`. */
export function Sortable<T>({
  label,
  items,
  itemKey,
  itemLabel,
  onReorder,
  grid = false,
  disabled = false,
  className,
  itemClassName,
  children,
}: SortableProps<T>) {
  const byKey = new Map(items.map((item) => [itemKey(item), item]))
  const pick = (keys: ReadonlyArray<string>) =>
    keys.flatMap((key) => {
      const item = byKey.get(key)
      return item === undefined ? [] : [item]
    })
  return (
    <parts.Root
      aria-label={label}
      value={[...byKey.keys()]}
      onValueChange={(keys) => onReorder(pick(keys))}
      orientation={grid ? 'grid' : 'vertical'}
      disabled={disabled}
      label={(key) => {
        const item = byKey.get(key)
        return item === undefined ? key : itemLabel(item)
      }}
      className={className}
    >
      {({ order }) =>
        pick(order).map((item, index) => (
          <parts.Item
            key={itemKey(item)}
            value={itemKey(item)}
            className={cn('data-moving:opacity-50', itemClassName)}
          >
            {children(item, index)}
          </parts.Item>
        ))
      }
    </parts.Root>
  )
}

/** Picks its item up: by dragging it, or with Space and then the arrow keys. */
export function Grip({ label, className }: { label: string; className?: string }) {
  return (
    <parts.Grip
      aria-label={label}
      {...buttonLook({ variant: 'ghost', size: 'sm' })}
      className={cn('cursor-grab touch-none', className)}
      render={<UiButton />}
    >
      <GripIcon />
    </parts.Grip>
  )
}

/** A picture or the like that a mouse can drag its item by too. */
export const GripArea = parts.Area

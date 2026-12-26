import type { ReactNode } from 'react'

import { formatCount } from '../lib/format'
import { Button } from './button'

/** What can be done to the selected rows of a list. It stays in view while the list scrolls. */
export function SelectionBar({
  noun,
  count,
  onClear,
  children,
}: {
  noun: string
  count: number
  onClear: () => void
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={`${noun.charAt(0).toUpperCase()}${noun.slice(1)} đã chọn`}
      className="sticky bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-3 shadow-lg dark:border-gray-700 dark:bg-gray-900"
    >
      <p className="mr-2 text-sm font-medium" role="status">
        Đã chọn {formatCount(count)} {noun}
      </p>
      {children}
      <Button size="sm" variant="ghost" className="ml-auto" onClick={onClear}>
        Bỏ chọn
      </Button>
    </div>
  )
}

import type { ReactNode } from 'react'

import { formatCount } from '../lib/format'
import type { SelectMore } from '../lib/use-list-selection'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { ConfirmDialog } from './confirm-dialog'
import { BusyLabel } from './ui'

/** What can be done to the selected rows of a list. It stays in view while the list scrolls. */
export function SelectionBar({
  noun,
  count,
  more,
  onClear,
  children,
}: {
  noun: string
  count: number
  /** Offers the rows of the other pages (see `useListSelection`). */
  more?: SelectMore
  onClear: () => void
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={`${noun.charAt(0).toUpperCase()}${noun.slice(1)} đã chọn`}
      className="sticky bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-lg border border-border-strong bg-surface px-4 py-3 shadow-lg"
    >
      <p className="mr-2 text-sm font-medium" role="status">
        Đã chọn {formatCount(count)} {noun}
      </p>
      {more && (
        <Button size="sm" variant="ghost" disabled={more.pending} onClick={more.select}>
          <BusyLabel busy={more.pending}>
            {more.count < more.total
              ? `Chọn ${formatCount(more.count)} ${noun} đầu tiên`
              : `Chọn tất cả ${formatCount(more.total)} ${noun}`}
          </BusyLabel>
        </Button>
      )}
      {more?.error && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(more.error)}
        </p>
      )}
      {children}
      <Button size="sm" variant="ghost" className="ml-auto" onClick={onClear}>
        Bỏ chọn
      </Button>
    </div>
  )
}

/** For what a press does at once to rows of several pages, which nobody has all seen. */
export function ConfirmManyDialog({
  title,
  onConfirm,
  onClose,
}: {
  title: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <ConfirmDialog
      title={title}
      description="Gồm cả những dòng ở các trang khác, theo bộ lọc đang bật."
      confirmLabel="Tiếp tục"
      tone="primary"
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        onConfirm()
      }}
    />
  )
}

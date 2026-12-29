import type { ReactNode } from 'react'

import { formatCount, upperFirst } from '../lib/format'
import type { SelectMore } from '../lib/use-list-selection'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { ConfirmDialog } from './confirm-dialog'
import { BusyLabel } from './ui'
import { t } from '../lib/text'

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
      aria-label={upperFirst(t('{noun} đã chọn', { noun }))}
      className="sticky bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-lg border border-border-strong bg-surface px-card py-3 shadow-lg"
    >
      <p className="mr-2 text-sm font-medium" role="status">
        {t('Đã chọn {count} {noun}', { count: formatCount(count), noun })}
      </p>
      {more && (
        <Button variant="ghost" disabled={more.pending} onClick={more.select}>
          <BusyLabel busy={more.pending}>
            {more.count < more.total
              ? t('Chọn {count} {noun} đầu tiên', { count: formatCount(more.count), noun })
              : t('Chọn tất cả {total} {noun}', { total: formatCount(more.total), noun })}
          </BusyLabel>
        </Button>
      )}
      {more?.error && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(more.error)}
        </p>
      )}
      {children}
      <Button variant="ghost" className="ml-auto" onClick={onClear}>
        {t('Bỏ chọn')}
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
      description={t('Gồm cả những dòng ở các trang khác, theo bộ lọc đang bật.')}
      confirmLabel={t('Tiếp tục')}
      tone="primary"
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        onConfirm()
      }}
    />
  )
}

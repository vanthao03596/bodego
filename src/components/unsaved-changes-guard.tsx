import { useBlocker } from '@tanstack/react-router'

import { ConfirmDialog } from './confirm-dialog'
import { t } from '../lib/text'

/**
 * Asks before leaving a form with unsaved edits: in-app navigation (links, the
 * back button) gets a dialog, closing the tab gets the browser's prompt. A save
 * that navigates away should pass `ignoreBlocker: true`.
 */
export function UnsavedChangesGuard({
  dirty,
  saving,
  keeps,
}: {
  dirty: boolean
  saving: boolean
  /** Whether the edits outlive a change of the search params, such as another page of a list. */
  keeps?: (next: Record<string, unknown>) => boolean
}) {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && !saving && !(current.pathname === next.pathname && keeps?.(next.search)),
    enableBeforeUnload: () => dirty && !saving,
    withResolver: true,
  })

  if (blocker.status !== 'blocked') return null
  return (
    <ConfirmDialog
      title={t('Bỏ các thay đổi chưa lưu?')}
      description={t('Bạn có thay đổi chưa lưu. Rời đi bây giờ sẽ mất các thay đổi đó.')}
      cancelLabel={t('Sửa tiếp')}
      confirmLabel={t('Bỏ thay đổi')}
      onCancel={blocker.reset}
      onConfirm={blocker.proceed}
    />
  )
}

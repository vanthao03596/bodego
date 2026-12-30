import { useBlocker } from '@tanstack/react-router'

import { ConfirmDialog } from './confirm-dialog'
import { useKeptWork } from '../lib/auth/auth'
import { m } from '../lib/text'

/**
 * Asks before leaving a form with unsaved edits: in-app navigation (links, the
 * back button) gets a dialog, closing the tab gets the browser's prompt. A save
 * that navigates away should pass `ignoreBlocker: true`. The edits also outlive the session.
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
  useKeptWork(dirty)
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && !saving && !(current.pathname === next.pathname && keeps?.(next.search)),
    enableBeforeUnload: () => dirty && !saving,
    withResolver: true,
  })

  if (blocker.status !== 'blocked') return null
  return (
    <ConfirmDialog
      title={m.discard_your_unsaved_changes()}
      description={m.you_have_changes_that_arent()}
      cancelLabel={m.keep_editing()}
      confirmLabel={m.discard_changes()}
      onCancel={blocker.reset}
      onConfirm={blocker.proceed}
    />
  )
}

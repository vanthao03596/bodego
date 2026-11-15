import { useBlocker } from '@tanstack/react-router'

import { ConfirmDialog } from './confirm-dialog'

/**
 * Asks before leaving a form with unsaved edits: in-app navigation (links, the
 * back button) gets a dialog, closing the tab gets the browser's prompt. A save
 * that navigates away should pass `ignoreBlocker: true`.
 */
export function UnsavedChangesGuard({ dirty, saving }: { dirty: boolean; saving: boolean }) {
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !saving,
    enableBeforeUnload: () => dirty && !saving,
    withResolver: true,
  })

  if (blocker.status !== 'blocked') return null
  return (
    <ConfirmDialog
      title="Discard unsaved changes?"
      description="You've made changes that aren't saved yet. Leaving now loses them."
      cancelLabel="Keep editing"
      confirmLabel="Discard changes"
      onCancel={blocker.reset}
      onConfirm={blocker.proceed}
    />
  )
}

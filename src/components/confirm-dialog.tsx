import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

import { Button } from './button'
import { Spinner } from './ui'

interface ConfirmDialogProps {
  title: string
  description: ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** `danger` (the default) for actions that destroy data or work. */
  tone?: 'danger' | 'primary'
  /** Keeps the dialog open and busy while the action runs. */
  pending?: boolean
  /** Shown when the action failed, so it can be retried or cancelled. */
  error?: string
  onConfirm: () => void
  onCancel: () => void
}

/**
 * A modal confirmation built on `<dialog>`, which provides focus trapping and
 * Escape for free. It opens when mounted: render it conditionally.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onCancel()
      }}
      className="m-auto w-full max-w-sm rounded-lg border border-gray-200 bg-white p-5 text-gray-900 shadow-xl backdrop:bg-gray-950/40 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
    >
      <h2 id={titleId} className="font-semibold">
        {title}
      </h2>
      <div className="mt-2 text-sm text-gray-600 dark:text-gray-400">{description}</div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onCancel} disabled={pending} autoFocus>
          {cancelLabel}
        </Button>
        <Button variant={tone} onClick={onConfirm} disabled={pending}>
          {pending && <Spinner className="size-3.5" />}
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}

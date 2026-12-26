import { useEffect, useId, useRef } from 'react'
import type { ReactNode, SyntheticEvent } from 'react'

import { cn, errorMessage } from '../lib/utils'
import { Button } from './button'
import { toast } from './toaster'
import { Spinner } from './ui'

/** For a mutation started by a dialog: closes it and says what happened. */
export const closeWith = (onClose: () => void, message: string) => ({
  onSuccess: () => {
    onClose()
    toast.success(message)
  },
})

interface FormDialogProps {
  title: string
  submitLabel: string
  cancelLabel?: string
  /** For actions that can't be taken back. */
  danger?: boolean
  wide?: boolean
  pending: boolean
  /** The failed submit, if any. */
  error: Error | null
  /** Blocks submitting while there's nothing to submit. */
  disabled?: boolean
  onSubmit: (event: SyntheticEvent) => void
  onClose: () => void
  children: ReactNode
}

/**
 * A short form in a modal `<dialog>`, which traps focus and closes on Escape.
 * It opens when mounted: render it conditionally, so every opening starts fresh.
 */
export function FormDialog({
  title,
  submitLabel,
  cancelLabel = 'Cancel',
  danger = false,
  wide = false,
  pending,
  error,
  disabled = false,
  onSubmit,
  onClose,
  children,
}: FormDialogProps) {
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
        if (!pending) onClose()
      }}
      className={cn(
        'm-auto w-[calc(100%-2rem)] rounded-lg border border-gray-200 bg-white p-5 text-gray-900 shadow-xl backdrop:bg-gray-950/40 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100',
        wide ? 'max-w-xl' : 'max-w-md',
      )}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          event.stopPropagation() // A dialog can sit inside another form.
          onSubmit(event)
        }}
      >
        <h2 id={titleId} className="font-semibold">
          {title}
        </h2>
        <fieldset disabled={pending} className="mt-4 grid gap-4">
          {children}
        </fieldset>
        {error && (
          <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
            {errorMessage(error)}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onClose} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            type="submit"
            variant={danger ? 'danger' : 'primary'}
            disabled={pending || disabled}
          >
            {pending && <Spinner className="size-3.5" />}
            {submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

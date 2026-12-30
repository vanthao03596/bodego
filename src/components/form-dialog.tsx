import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import type { ReactNode, SyntheticEvent } from 'react'

import { useKeptWork } from '../lib/auth/auth'
import { cn, errorMessage } from '../lib/utils'
import { Button } from './button'
import { toast } from './toaster'
import { BusyLabel } from './ui'
import { m } from '../lib/text'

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
  wide?: boolean | 'table'
  /** Escape doesn't close it, for when there's much to lose. */
  keepOnEscape?: boolean
  /** An AI agent can't submit it alone. `danger` dialogs always have this. */
  needsPerson?: boolean
  pending: boolean
  error: Error | null
  /** Blocks submitting while there's nothing to submit. */
  disabled?: boolean
  onSubmit: (event: SyntheticEvent) => void
  onClose: () => void
  children: ReactNode
}

/**
 * A short form over the page. It opens when mounted: render it conditionally, so
 * every opening starts fresh. A press outside doesn't close it, which would lose
 * what was typed.
 */
export function FormDialog({
  title,
  submitLabel,
  cancelLabel = m.cancel(),
  danger = false,
  wide = false,
  keepOnEscape = false,
  needsPerson = false,
  pending,
  error,
  disabled = false,
  onSubmit,
  onClose,
  children,
}: FormDialogProps) {
  useKeptWork(true)
  return (
    <Dialog
      open
      closeOnOutsidePress={false}
      onOpenChange={(_open, { reason }) => {
        if (!pending && !(keepOnEscape && reason === 'escape-key')) onClose()
      }}
    >
      <DialogBackdrop />
      {/* Outside any form it's rendered in, whose fields and buttons it would join. */}
      <DialogContent
        container={document.body}
        className={wide ? cn('sm:w-full', wide === 'table' ? 'max-w-5xl' : 'max-w-xl') : undefined}
      >
        <DialogTitle>{title}</DialogTitle>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            event.stopPropagation() // A dialog can sit inside another form.
            onSubmit(event)
          }}
        >
          <fieldset disabled={pending} className="grid min-w-0 gap-4">
            {children}
          </fieldset>
          {error && (
            <p role="alert" className="text-danger">
              {errorMessage(error)}
            </p>
          )}
          <div className="mt-1 flex justify-end gap-2">
            <DialogClose disabled={pending}>{cancelLabel}</DialogClose>
            <Button
              type="submit"
              variant={danger ? 'danger' : 'primary'}
              data-agent-confirm={danger || needsPerson ? title : undefined}
              disabled={pending || disabled}
            >
              <BusyLabel busy={pending}>{submitLabel}</BusyLabel>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

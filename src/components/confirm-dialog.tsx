import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@ui-sdk/react/alert-dialog'
import type { ReactNode } from 'react'

import { buttonLook } from './styles'
import { BusyLabel } from './ui'
import { m } from '../lib/text'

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
 * Asks before an action. It opens when mounted and closes when the caller stops
 * rendering it, so that it can stay open while the action runs.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = m.cancel(),
  tone = 'danger',
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <AlertDialog
      open
      onOpenChange={(_open, details) => {
        if (pending) return
        if (details.returnValue === 'confirm') onConfirm()
        else onCancel()
      }}
    >
      <AlertDialogBackdrop />
      {/* Outside any form it's rendered in, whose fields and buttons it would join. */}
      <AlertDialogContent container={document.body}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription render={<div />}>{description}</AlertDialogDescription>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <AlertDialogClose disabled={pending}>{cancelLabel}</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            disabled={pending}
            data-agent-confirm={title}
            {...buttonLook({ variant: tone })}
          >
            <BusyLabel busy={pending}>{confirmLabel}</BusyLabel>
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { MutationOptions, QueryKey } from '@tanstack/react-query'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { isOutdated } from '../lib/crud/seen'
import { useCan } from '../lib/auth/auth'
import type { Permission } from '../lib/auth/permissions'
import { cn, errorMessage } from '../lib/utils'
import { BackButton } from './back-button'
import { Button } from './button'
import { ConfirmDialog } from './confirm-dialog'
import { TrashIcon } from './icons'
import { toast } from './toaster'
import { BusyLabel, Card, CardHeader, Skeleton } from './ui'
import { UnsavedChangesGuard } from './unsaved-changes-guard'
import { t } from '../lib/text'

/** The top of a page about one record. */
export function RecordHeader({
  back,
  title,
  badges,
  description,
  actions,
  siblings,
}: {
  /** A link to the list, for when there's no page to go back to. */
  back: ReactNode
  title: string
  badges?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  /** Links to the records before and after this one. */
  siblings?: ReactNode
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BackButton fallback={back} />
        {siblings && <div className="flex gap-1">{siblings}</div>}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        {/* As in `PageHeader`. */}
        <div className={cn('min-w-0', Boolean(actions) && 'title-line')}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
            {badges}
          </div>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}

/** One group of fields on a longer form. */
export function FormSection({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <Card>
      <CardHeader title={title} actions={actions} />
      {description && <p className="px-card pt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-card pt-4 pb-card">{children}</div>
    </Card>
  )
}

/** Save button, error and the unsaved-changes prompt. Hidden from people who can't save. */
export function FormFooter({
  needs,
  dirty,
  saving,
  waiting = false,
  error,
  submitLabel,
  secondary,
  ready = false,
  onDiscard,
}: {
  /** What it takes to save. */
  needs: Permission | 'admin'
  dirty: boolean
  saving: boolean
  /** Holds back saving, for example until a file is uploaded, and says why. */
  waiting?: string | false
  error: Error | null
  submitLabel: string
  /** Another way to save, before the main one. */
  secondary?: ReactNode
  /** The main button works without edits too, because it does more than save. */
  ready?: boolean
  /** Drops the edits. Offered when someone else changed the record meanwhile. */
  onDiscard?: () => void
}) {
  if (!useCan(needs)) return null
  return (
    <div className="sticky bottom-0 z-10 -mx-1 mt-page flex flex-wrap items-center justify-end gap-4 border-t border-border bg-canvas/90 px-1 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
      {error && (
        <p role="alert" className="min-w-0 flex-1 text-sm text-danger">
          {t('Không lưu được: {error}', { error: errorMessage(error) })}
        </p>
      )}
      {onDiscard && dirty && !saving && isOutdated(error) && (
        <Button onClick={onDiscard}>{t('Bỏ thay đổi, xem bản mới')}</Button>
      )}
      {waiting && (
        <p role="status" className="text-sm text-muted-foreground">
          {waiting}
        </p>
      )}
      {secondary}
      <Button
        type="submit"
        variant="primary"
        disabled={!(dirty || ready) || saving || waiting !== false}
      >
        <BusyLabel busy={saving}>{submitLabel}</BusyLabel>
      </Button>
      <UnsavedChangesGuard dirty={dirty || waiting !== false} saving={saving} />
    </div>
  )
}

/** Deletes the record on screen, after asking. */
export function DeleteButton({
  needs,
  name,
  description,
  mutation,
  queryKey,
  leave,
}: {
  /** What it takes to delete. */
  needs: Permission | 'admin'
  name: string
  description: string
  mutation: MutationOptions<void, Error, void>
  /** The record's own query, dropped from the cache once the page has moved on. */
  queryKey: QueryKey
  /** Goes back to the list. Pass `ignoreBlocker: true`. */
  leave: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const queryClient = useQueryClient()
  const remove = useMutation(mutation)
  const busy = remove.isPending || remove.isSuccess

  if (!useCan(needs)) return null
  return (
    <>
      <Button className="text-danger" onClick={() => setConfirming(true)}>
        <TrashIcon />
        {t('Xóa')}
      </Button>
      {confirming && (
        <ConfirmDialog
          title={t('Xóa {name}?', { name })}
          description={description}
          confirmLabel={t('Xóa')}
          pending={busy}
          error={remove.error ? errorMessage(remove.error) : undefined}
          onCancel={() => {
            setConfirming(false)
            remove.reset()
          }}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: async () => {
                await leave()
                // After leaving, so this dialog no longer hides it from screen readers.
                toast.success(t('Đã xóa {name}.', { name }))
                queryClient.removeQueries({ queryKey, exact: true })
              },
            })
          }
        />
      )}
    </>
  )
}

export function RecordPending({ className = 'max-w-record' }: { className?: string }) {
  return (
    <div className={cn('space-y-page', className)} role="status" aria-label={t('Đang tải')}>
      <Skeleton className="h-control-sm w-20" />
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-page lg:grid-cols-aside">
        <Skeleton className="h-72" />
        <Skeleton className="h-48" />
      </div>
    </div>
  )
}

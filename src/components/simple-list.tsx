import { useMutation } from '@tanstack/react-query'
import type { MutationOptions } from '@tanstack/react-query'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { useCan } from '../lib/auth/auth'
import type { Permission } from '../lib/auth/permissions'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { ConfirmDialog } from './confirm-dialog'
import { DataTable } from './data-table'
import type { Column } from './data-table'
import { PlusIcon } from './icons'
import { toast } from './toaster'
import { EmptyState, PageHeader } from './ui'

interface SimpleListProps<T> {
  /** What it takes to add and change these, and to delete them. */
  needs: { edit: Permission; remove: Permission }
  title: string
  description: string
  /** What one of these is called, e.g. "địa điểm". */
  noun: string
  rows: ReadonlyArray<T>
  columns: ReadonlyArray<Column<T>>
  remove: (id: number) => MutationOptions<void, Error, void>
  deleteDescription: string
  /** The dialog for a new record (null) or an existing one. */
  form: (record: T | null, onClose: () => void) => ReactNode
}

/** Settings with a handful of records and a few fields each: everything happens on one page. */
export function SimpleList<T extends { id: number; name: string }>({
  needs,
  title,
  description,
  noun,
  rows,
  columns,
  remove,
  deleteDescription,
  form,
}: SimpleListProps<T>) {
  const canEdit = useCan(needs.edit)
  const canRemove = useCan(needs.remove)
  const [editing, setEditing] = useState<T | 'new' | null>(null)
  const [deleting, setDeleting] = useState<T | null>(null)

  const actions: Column<T> = {
    id: 'actions',
    phone: 'plain',
    header: <span className="sr-only">Thao tác</span>,
    align: 'right',
    cell: (record) => (
      <span className="inline-flex gap-1 max-md:flush-l md:flush-r">
        {canEdit && (
          <Button
            variant="ghost"
            size="sm"
            data-row-action
            aria-label={`Sửa ${record.name}`}
            onClick={() => setEditing(record)}
          >
            Sửa
          </Button>
        )}
        {canRemove && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Xóa ${record.name}`}
            onClick={() => setDeleting(record)}
          >
            Xóa
          </Button>
        )}
      </span>
    ),
  }

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={title}
        description={description}
        actions={
          canEdit && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              <PlusIcon />
              Thêm {noun}
            </Button>
          )
        }
      />
      {rows.length === 0 ? (
        <EmptyState title={`Chưa có ${noun} nào`} />
      ) : (
        <DataTable
          caption={title}
          columns={canEdit || canRemove ? [...columns, actions] : columns}
          rows={rows}
          rowKey={(record) => record.id}
        />
      )}
      {editing && form(editing === 'new' ? null : editing, () => setEditing(null))}
      {deleting && (
        <DeleteDialog
          name={deleting.name}
          description={deleteDescription}
          mutation={remove(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

function DeleteDialog({
  name,
  description,
  mutation,
  onClose,
}: {
  name: string
  description: string
  mutation: MutationOptions<void, Error, void>
  onClose: () => void
}) {
  const remove = useMutation(mutation)
  return (
    <ConfirmDialog
      title={`Xóa ${name}?`}
      description={description}
      confirmLabel="Xóa"
      pending={remove.isPending}
      error={remove.error ? errorMessage(remove.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        remove.mutate(undefined, {
          onSuccess: () => {
            onClose()
            toast.success(`Đã xóa ${name}.`)
          },
        })
      }
    />
  )
}

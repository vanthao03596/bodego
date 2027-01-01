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
import { m } from '../lib/text'
import type { Noun } from '../lib/text'

interface SimpleListProps<T> {
  /** What it takes to add and change these, and to delete them. */
  needs: { edit: Permission; remove: Permission }
  title: string
  description: string
  /** What one of these is called, e.g. "địa điểm". */
  noun: Noun
  rows: ReadonlyArray<T>
  columns: ReadonlyArray<Column<T>>
  remove: (id: number) => MutationOptions<void, Error, void>
  /** Whether this one can't be deleted. */
  stays?: (record: T) => boolean
  deleteDescription: string
  /** The dialog for a new record (null) or an existing one. */
  form: (record: T | null, onClose: () => void) => ReactNode
}

export const nameColumn: Column<{ name: string }> = {
  id: 'name',
  header: m.name(),
  cell: ({ name }) => <span className="font-medium">{name}</span>,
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
  stays,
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
    header: <span className="sr-only">{m.actions()}</span>,
    align: 'right',
    cell: (record) => (
      <span className="inline-flex gap-1 max-md:flush-l md:flush-r">
        {canEdit && (
          <Button
            variant="ghost"
            size="sm"
            data-row-action
            aria-label={m.edit_name({ name: record.name })}
            onClick={() => setEditing(record)}
          >
            {m.edit()}
          </Button>
        )}
        {canRemove && !stays?.(record) && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={m.delete_name({ name: record.name })}
            onClick={() => setDeleting(record)}
          >
            {m.delete()}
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
              {m.add_noun({ noun: noun({ count: 1 }) })}
            </Button>
          )
        }
      />
      {rows.length === 0 ? (
        <EmptyState title={m.no_noun_yet({ noun: noun({ count: 2 }) })} />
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
      title={m.delete_name_question({ name })}
      description={description}
      confirmLabel={m.delete()}
      pending={remove.isPending}
      error={remove.error ? errorMessage(remove.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        remove.mutate(undefined, {
          onSuccess: () => {
            onClose()
            toast.success(m.deleted_name({ name }))
          },
        })
      }
    />
  )
}

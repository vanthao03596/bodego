import { useMutation } from '@tanstack/react-query'

import { ConfirmDialog } from '../../../components/confirm-dialog'
import { toast } from '../../../components/toaster'
import { pagesResource } from '../../../features/website/api'
import { m } from '../../../lib/text'
import { errorMessage } from '../../../lib/utils'

interface Props {
  page: { id: number; title: string }
  onClose: () => void
  onDone?: () => void
}

export function HidePageDialog({ page: { id, title }, onClose, onDone }: Props) {
  const hide = useMutation(pagesResource.action(id, 'hide'))
  return (
    <ConfirmDialog
      title={m.website_hide_page_question({ name: title })}
      description={m.website_hide_page_hint()}
      confirmLabel={m.website_hide_page()}
      pending={hide.isPending}
      error={hide.error ? errorMessage(hide.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        hide.mutate(undefined, {
          onSuccess: () => {
            onClose()
            // In place of what the editor said last.
            toast.success(m.website_page_hidden_now({ name: title }), 'website')
            onDone?.()
          },
        })
      }
    />
  )
}

export function DeletePageDialog({ page: { id, title }, onClose, onDone }: Props) {
  const remove = useMutation(pagesResource.mutations.remove(id))
  return (
    <ConfirmDialog
      title={m.delete_name_question({ name: title })}
      description={m.website_delete_page_hint()}
      confirmLabel={m.website_delete_page()}
      pending={remove.isPending}
      error={remove.error ? errorMessage(remove.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        remove.mutate(undefined, {
          onSuccess: () => {
            onClose()
            toast.success(m.deleted_name({ name: title }))
            onDone?.()
          },
        })
      }
    />
  )
}

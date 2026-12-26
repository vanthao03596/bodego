import { useMutation } from '@tanstack/react-query'

import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { FormNumberField } from '../../components/number-input'
import type { QuickCreate } from '../../components/quick-create'
import { toast } from '../../components/toaster'
import { wholeText } from '../../lib/money'
import { useZodForm } from '../../lib/use-zod-form'
import { groupsResource } from './api'
import { groupFormSchema } from './model'
import type { CustomerGroup } from './model'

interface GroupDialogProps {
  /** The group to edit, or null for a new one. */
  group: CustomerGroup | null
  /** What a new one is called at first. */
  text?: string
  onClose: () => void
  onSaved?: (group: CustomerGroup) => void
}

export function GroupDialog({ group, text = '', onClose, onSaved }: GroupDialogProps) {
  const create = useMutation(groupsResource.mutations.create())
  const update = useMutation(groupsResource.mutations.update(group?.id ?? 0))
  const save = group ? update : create
  const done = {
    onSuccess: (saved: CustomerGroup) => {
      onClose()
      onSaved?.(saved)
      toast.success(`Đã lưu ${saved.name}.`)
    },
  }
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: groupFormSchema,
    values: { name: group?.name ?? text, minOrders: wholeText(group?.minOrders) },
    serverError: save.error,
    onSubmit: (values, changes) =>
      group ? update.mutate(changes, done) : create.mutate(values, done),
  })

  return (
    <FormDialog
      title={group ? 'Sửa nhóm' : 'Thêm nhóm'}
      submitLabel="Lưu"
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty && !text}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Tên"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <FormNumberField
        label="Số đơn để tự động vào nhóm"
        hint="Để trống nếu chỉ thêm khách thủ công ở trang của khách."
        error={errors.minOrders?.message}
        control={control}
        name="minOrders"
      />
    </FormDialog>
  )
}

/** For a picker of customer groups. */
export const createGroup: QuickCreate<CustomerGroup> = {
  noun: 'nhóm',
  dialog: (props) => <GroupDialog group={null} {...props} />,
}

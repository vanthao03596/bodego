import { useMutation } from '@tanstack/react-query'

import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import type { QuickCreate } from '../../components/quick-create'
import { toast } from '../../components/toaster'
import { useZodForm } from '../../lib/use-zod-form'
import { categoriesResource, categoryFormSchema } from './api'
import type { Category } from './api'

interface CategoryDialogProps {
  /** The category to edit, or null for a new one. */
  category: Category | null
  /** What a new one is called at first. */
  text?: string
  onClose: () => void
  onSaved?: (category: Category) => void
}

export function CategoryDialog({ category, text = '', onClose, onSaved }: CategoryDialogProps) {
  const create = useMutation(categoriesResource.mutations.create())
  const update = useMutation(categoriesResource.mutations.update(category?.id ?? 0))
  const save = category ? update : create
  const done = {
    onSuccess: (saved: Category) => {
      onClose()
      onSaved?.(saved)
      toast.success(`Đã lưu ${saved.name}.`)
    },
  }
  const {
    register,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: categoryFormSchema,
    values: { name: category?.name ?? text },
    serverError: save.error,
    onSubmit: (values, changes) =>
      category ? update.mutate(changes, done) : create.mutate(values, done),
  })

  return (
    <FormDialog
      title={category ? 'Sửa danh mục' : 'Thêm danh mục'}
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
    </FormDialog>
  )
}

/** For a picker of categories. */
export const createCategory: QuickCreate<Category> = {
  noun: 'danh mục',
  dialog: (props) => <CategoryDialog category={null} {...props} />,
}

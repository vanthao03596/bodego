import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { SimpleList } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  allCategoriesQuery,
  categoriesResource,
  categoryFormSchema,
} from '../../features/categories/api'
import type { Category } from '../../features/categories/api'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'

export const Route = createFileRoute('/_app/categories')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allCategoriesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Danh mục') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: CategoriesPage,
})

function CategoriesPage() {
  const { data } = useSuspenseQuery(allCategoriesQuery)
  return (
    <SimpleList
      title="Danh mục"
      description="Cho biết sản phẩm thuộc loại nào. Bộ sưu tập có thể chọn sản phẩm theo danh mục."
      noun="danh mục"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Tên',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'productCount',
          header: 'Sản phẩm',
          cell: ({ id, name, productCount }) => (
            <Link
              to="/products"
              search={{ categoryId: id }}
              aria-label={`${formatCount(productCount)} sản phẩm trong ${name}`}
              className="text-blue-600 hover:underline dark:text-blue-400"
            >
              {formatCount(productCount)}
            </Link>
          ),
        },
      ]}
      remove={categoriesResource.mutations.remove}
      deleteDescription="Sản phẩm vẫn còn nhưng không có danh mục."
      form={(category, onClose) => <CategoryDialog category={category} onClose={onClose} />}
    />
  )
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const create = useMutation(categoriesResource.mutations.create())
  const update = useMutation(categoriesResource.mutations.update(category?.id ?? 0))
  const save = category ? update : create
  const done = {
    onSuccess: ({ name }: Category) => {
      onClose()
      toast.success(`Đã lưu ${name}.`)
    },
  }
  const {
    register,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: categoryFormSchema,
    values: { name: category?.name ?? '' },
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
      disabled={!isDirty}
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

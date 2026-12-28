import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { collectionsResource } from '../../../features/collections/api'
import { toCollectionForm } from '../../../features/collections/model'
import { CollectionForm } from './-components/collection-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/collections_/$collectionId')({
  params: {
    parse: ({ collectionId }) => ({ collectionId: parseIdParam(collectionId) }),
    stringify: ({ collectionId }) => ({ collectionId: String(collectionId) }),
  },
  context: ({ params }) => ({
    recordQuery: collectionsResource.queries.detail(params.collectionId),
  }),
  loader: async ({ context }) => {
    const [collection] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allCategoriesQuery),
    ])
    return collection
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: pageTitle(loaderData ? loaderData.title : t('Bộ sưu tập // one'), t('Bộ sưu tập')) },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy bộ sưu tập')}
      description={t('Không có bộ sưu tập nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/collections">{t('Tất cả bộ sưu tập')}</ButtonLink>}
    />
  ),
  component: CollectionPage,
})

function CollectionPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(collectionsResource.mutations.update(record.id))
  const name = record.title

  return (
    // Another collection is another form.
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/collections" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả bộ sưu tập')}
          </ButtonLink>
        }
        title={name}
        actions={
          <>
            <DeleteButton
              needs="products.delete"
              name={name}
              description={t('Sản phẩm trong đó vẫn còn. Không thể hoàn tác thao tác này.')}
              mutation={collectionsResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/collections', ignoreBlocker: true })}
            />
          </>
        }
      />
      <CollectionForm
        values={toCollectionForm(record)}
        collection={record}
        submitLabel={t('Lưu thay đổi')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(
            withSeen(changes, opened, { includedIds: 'included', excludedIds: 'excluded' }),
            {
              onSuccess: (saved) => {
                reset(toCollectionForm(saved))
                toast.success(t('Đã lưu {name}.', { name: saved.title }))
              },
            },
          )
        }
      />
    </div>
  )
}

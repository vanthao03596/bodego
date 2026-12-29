import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { collectionsResource } from '../../../features/collections/api'
import { toCollectionForm } from '../../../features/collections/model'
import { CollectionForm } from './-components/collection-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/collections_/$collectionId')({
  params: idParam('collectionId'),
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
    meta: [{ title: pageTitle(loaderData ? loaderData.title : m.collection(), m.collections()) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.collections_not_found()}
      description={m.collections_theres_no_collection()}
      action={<ButtonLink to="/collections">{m.collections_all_collections()}</ButtonLink>}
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
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/collections">{m.collections_all_collections()}</BackLink>}
        title={name}
        actions={
          <DeleteButton
            needs="products.delete"
            name={name}
            description={m.collections_its_products_stay()}
            mutation={collectionsResource.mutations.remove(record.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/collections', ignoreBlocker: true })}
          />
        }
      />
      <CollectionForm
        values={toCollectionForm(record)}
        record={record}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(
            withSeen(changes, opened, { includedIds: 'included', excludedIds: 'excluded' }),
            {
              onSuccess: (saved) => {
                reset(toCollectionForm(saved))
                toast.success(m.saved_name({ name: saved.title }))
              },
            },
          )
        }
      />
    </div>
  )
}

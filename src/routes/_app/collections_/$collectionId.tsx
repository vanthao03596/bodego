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
import { CollectionForm } from '../../../features/collections/collection-form'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'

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
    meta: [{ title: pageTitle(loaderData ? loaderData.title : 'Collection', 'Collections') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Collection not found"
      description="There's no collection with that ID. It may have been deleted."
      action={<ButtonLink to="/collections">All collections</ButtonLink>}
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
    <div key={record.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/collections" variant="ghost" size="sm" className="-ml-2.5">
            All collections
          </ButtonLink>
        }
        title={name}
        actions={
          <>
            <DeleteButton
              name={name}
              description="The products in it stay. This can't be undone."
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
        submitLabel={save.isPending ? 'Saving' : 'Save changes'}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset) =>
          save.mutate(changes, {
            onSuccess: (saved) => {
              reset(toCollectionForm(saved))
              toast.success(`Saved ${saved.title}.`)
            },
          })
        }
      />
    </div>
  )
}

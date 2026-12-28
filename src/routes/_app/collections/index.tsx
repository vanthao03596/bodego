import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { collectionsResource } from '../../../features/collections/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/collections/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: collectionsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: CollectionsResults,
})

function CollectionsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="collections"
      data={data}
      caption={t('Bộ sưu tập')}
      noun={t('bộ sưu tập // noun')}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}

import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { draftsResource } from '../../../features/orders/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/drafts/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: draftsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: DraftsResults,
})

function DraftsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir, kind } = Route.useSearch()
  return (
    <ListResults
      list="drafts"
      data={data}
      caption={m.drafts_and_carts()}
      noun={kind === 'draft' ? m.noun_draft : m.noun_abandoned_cart}
      columns={columns}
      sort={{ sort, dir }}
      view={{ kind }}
    />
  )
}

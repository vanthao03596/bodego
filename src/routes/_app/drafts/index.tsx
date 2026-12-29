import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { draftsResource } from '../../../features/orders/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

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
      caption={t('Đơn nháp và giỏ hàng')}
      noun={kind === 'draft' ? t('đơn nháp // noun') : t('giỏ hàng bỏ dở // noun')}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
      view={{ kind }}
    />
  )
}

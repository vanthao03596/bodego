import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { activityResource } from '../../../features/activity/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/activity/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: activityResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: ActivityResults,
})

function ActivityResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="activity"
      data={data}
      caption={t('Nhật ký')}
      noun={t('việc // noun')}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}

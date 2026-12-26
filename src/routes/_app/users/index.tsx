import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { usersResource } from '../../../features/users/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'

export const Route = createFileRoute('/_app/users/')({
  // Every search param here changes the data. A param that only changes
  // presentation (a table/cards toggle, say) belongs out of the deps, so
  // switching it doesn't refetch.
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ usersQueryOptions: usersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.usersQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: UsersResults,
})

function UsersResults() {
  const { usersQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(usersQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="users"
      data={data}
      caption="Nhân viên"
      noun="nhân viên"
      columns={columns}
      rowKey={(user) => user.id}
      sort={{ sort, dir }}
    />
  )
}

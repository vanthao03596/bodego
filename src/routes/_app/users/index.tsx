import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { usersResource } from '../../../features/users/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/users/')({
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
      caption={t('Nhân viên')}
      noun={t('nhân viên // noun')}
      columns={columns}
      sort={{ sort, dir }}
    />
  )
}

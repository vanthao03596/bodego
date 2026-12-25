import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, Navigate, createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { ListFooter } from '../../../components/list-footer'
import { ButtonLink, SortLink } from '../../../components/links'
import { Avatar, EmptyState, ListSkeleton } from '../../../components/ui'
import { usersResource } from '../../../features/users/api'
import { RoleBadge, UserStatusBadge } from '../../../features/users/badges'
import type { User, UserSortKey } from '../../../features/users/model'
import { formatDate } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { useIsRefreshing } from '../../../lib/use-is-refreshing'
import { cn } from '../../../lib/utils'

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

const columns: Array<Column<User, UserSortKey>> = [
  {
    id: 'name',
    header: 'Name',
    sortKey: 'name',
    cell: (user) => (
      <div className="flex items-center gap-3">
        <Avatar name={user.name} />
        <Link
          to="/users/$userId"
          params={{ userId: user.id }}
          className="font-medium hover:underline"
        >
          {user.name}
        </Link>
      </div>
    ),
  },
  {
    id: 'email',
    header: 'Email',
    sortKey: 'email',
    className: 'text-gray-600 dark:text-gray-400',
    cell: (user) => user.email,
  },
  { id: 'role', header: 'Role', cell: (user) => <RoleBadge role={user.role} /> },
  { id: 'status', header: 'Status', cell: (user) => <UserStatusBadge status={user.status} /> },
  {
    id: 'createdAt',
    header: 'Created',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: (user) => formatDate(user.createdAt),
  },
]

function UsersResults() {
  const { usersQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(usersQueryOptions)
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const refreshing = useIsRefreshing()

  // A bookmarked page number can outlive the data behind it.
  if (data.pageCount > 0 && data.page > data.pageCount) {
    return (
      <Navigate
        from={Route.fullPath}
        search={(prev) => ({ ...prev, page: data.pageCount })}
        replace
      />
    )
  }

  if (data.items.length === 0) {
    return (
      <EmptyState
        title="No staff match"
        description="Try a different search, or clear the filters."
        action={
          <ButtonLink
            from={Route.fullPath}
            search={({ sort, dir, pageSize }) => ({ sort, dir, pageSize })}
          >
            Clear filters
          </ButtonLink>
        }
      />
    )
  }

  return (
    <div className={cn('space-y-4 transition-opacity', refreshing && 'opacity-60')}>
      <DataTable
        caption="Staff"
        columns={columns}
        rows={data.items}
        rowKey={(user) => user.id}
        sort={{ sort: search.sort, dir: search.dir }}
        renderSortLink={(next, props) => (
          <SortLink
            {...props}
            from={Route.fullPath}
            search={(prev) => ({ ...prev, ...next, page: 1 })}
          />
        )}
      />
      <ListFooter
        result={data}
        noun={{ one: 'person', other: 'people' }}
        onPageSizeChange={(pageSize) =>
          navigate({ search: (prev) => ({ ...prev, pageSize, page: 1 }) })
        }
        renderPageLink={(page, props) => (
          <Link {...props} from={Route.fullPath} search={(prev) => ({ ...prev, page })} />
        )}
      />
    </div>
  )
}

import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, Navigate, createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { ListFooter } from '../../../components/list-footer'
import { ButtonLink, SortLink } from '../../../components/links'
import { EmptyState, ListSkeleton } from '../../../components/ui'
import { projectsResource } from '../../../features/projects/api'
import { ProjectStatusBadge } from '../../../features/projects/badges'
import type { Project, ProjectSortKey } from '../../../features/projects/model'
import { formatDate } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { useIsRefreshing } from '../../../lib/use-is-refreshing'
import { cn } from '../../../lib/utils'

export const Route = createFileRoute('/_app/projects/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ projectsQueryOptions: projectsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.projectsQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: ProjectsResults,
})

const columns: Array<Column<Project, ProjectSortKey>> = [
  {
    id: 'name',
    header: 'Name',
    sortKey: 'name',
    cell: (project) => (
      <Link
        to="/projects/$projectId"
        params={{ projectId: project.id }}
        className="font-medium hover:underline"
      >
        {project.name}
      </Link>
    ),
  },
  {
    id: 'owner',
    header: 'Owner',
    // The owner's name comes joined in from the API. Renaming or deleting that
    // user invalidates this list like any other write, so it's never outdated.
    cell: (project) =>
      project.owner ? (
        <Link
          to="/users/$userId"
          params={{ userId: project.owner.id }}
          className="hover:underline"
        >
          {project.owner.name}
        </Link>
      ) : (
        <span className="text-gray-500 dark:text-gray-400">Unassigned</span>
      ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: (project) => <ProjectStatusBadge status={project.status} />,
  },
  {
    id: 'createdAt',
    header: 'Created',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: (project) => formatDate(project.createdAt),
  },
]

function ProjectsResults() {
  const { projectsQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(projectsQueryOptions)
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const refreshing = useIsRefreshing()

  // A bookmarked page number can outlive the data behind it.
  if (data.pageCount > 0 && data.page > data.pageCount) {
    return (
      <Navigate from={Route.fullPath} search={(prev) => ({ ...prev, page: data.pageCount })} replace />
    )
  }

  if (data.items.length === 0) {
    return (
      <EmptyState
        title="No projects match"
        description="Try a different search, or clear the filters."
        action={
          <ButtonLink from={Route.fullPath} search={({ sort, dir, pageSize }) => ({ sort, dir, pageSize })}>
            Clear filters
          </ButtonLink>
        }
      />
    )
  }

  return (
    <div className={cn('space-y-4 transition-opacity', refreshing && 'opacity-60')}>
      <DataTable
        caption="Projects"
        columns={columns}
        rows={data.items}
        rowKey={(project) => project.id}
        sort={{ sort: search.sort, dir: search.dir }}
        renderSortLink={(next, props) => (
          <SortLink {...props} from={Route.fullPath} search={(prev) => ({ ...prev, ...next, page: 1 })} />
        )}
      />
      <ListFooter
        result={data}
        noun={{ one: 'project', other: 'projects' }}
        onPageSizeChange={(pageSize) => navigate({ search: (prev) => ({ ...prev, pageSize, page: 1 }) })}
        renderPageLink={(page, props) => (
          <Link {...props} from={Route.fullPath} search={(prev) => ({ ...prev, page })} />
        )}
      />
    </div>
  )
}

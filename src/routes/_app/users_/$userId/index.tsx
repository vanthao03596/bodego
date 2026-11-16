import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { Button } from '../../../../components/button'
import { Card, CardHeader, DescriptionList, Skeleton } from '../../../../components/ui'
import { ownedProjectsPageSize, ownedProjectsQuery } from '../../../../features/projects/api'
import { ProjectStatusBadge } from '../../../../features/projects/badges'
import { userRoleLabels, userStatusLabels } from '../../../../features/users/model'
import { formatDateTime, formatRelative } from '../../../../lib/format'
import { deferQuery } from '../../../../lib/route-loading'
import { errorMessage } from '../../../../lib/utils'

export const Route = createFileRoute('/_app/users_/$userId/')({
  context: ({ params: { userId } }) => ({
    ownedProjectsQueryOptions: ownedProjectsQuery(userId),
  }),
  // Another resource's data about this user. The page doesn't wait for it:
  // the card has its own loading and error states.
  loader: ({ context }) => {
    deferQuery(context.queryClient, context.ownedProjectsQueryOptions)
  },
  component: UserOverview,
})

function UserOverview() {
  // Inherited from the parent route, which already loaded the user.
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)

  return (
    <div className="grid max-w-2xl gap-6">
      <Card>
        <CardHeader title="Details" />
        <DescriptionList
          className="px-5 pt-3 pb-5"
          items={[
            { label: 'Name', value: user.name },
            { label: 'Email', value: user.email },
            { label: 'Role', value: userRoleLabels[user.role] },
            { label: 'Status', value: userStatusLabels[user.status] },
            {
              label: 'Created',
              value: `${formatDateTime(user.createdAt)} (${formatRelative(user.createdAt)})`,
            },
            { label: 'User ID', value: String(user.id) },
          ]}
        />
      </Card>
      <Card>
        <CardHeader title="Projects" />
        <OwnedProjects />
      </Card>
    </div>
  )
}

/**
 * The loader doesn't wait for this list, so it handles its own loading and
 * error states. If it fails, the rest of the page stays.
 */
function OwnedProjects() {
  const { ownedProjectsQueryOptions } = Route.useRouteContext()
  const { data, error, isFetching, refetch } = useQuery(ownedProjectsQueryOptions)

  if (data) {
    if (data.items.length === 0) {
      return <p className="px-5 py-6 text-sm text-gray-600 dark:text-gray-400">Owns no projects.</p>
    }
    return (
      <>
        <ul className="divide-y divide-gray-100 px-5 pb-2 dark:divide-gray-800">
          {data.items.map((project) => (
            <li key={project.id} className="flex items-center justify-between gap-3 py-3">
              <Link
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="min-w-0 truncate font-medium hover:underline"
              >
                {project.name}
              </Link>
              <ProjectStatusBadge status={project.status} />
            </li>
          ))}
        </ul>
        {data.total > data.items.length && (
          <p className="px-5 pb-4 text-sm text-gray-600 dark:text-gray-400">
            And {data.total - data.items.length} more.
          </p>
        )}
      </>
    )
  }
  if (error && !isFetching) {
    return (
      <div role="alert" className="mx-5 mb-5 rounded-md bg-red-50 p-4 text-sm dark:bg-red-950/40">
        <p className="font-medium text-red-900 dark:text-red-200">Projects didn't load</p>
        <p className="mt-1 text-red-800 dark:text-red-300">{errorMessage(error)}</p>
        <Button size="sm" className="mt-3" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-4 px-5 py-4" aria-hidden="true">
      {Array.from({ length: Math.min(3, ownedProjectsPageSize) }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  )
}

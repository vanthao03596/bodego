import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { Card, CardHeader, DescriptionList } from '../../../../components/ui'
import { projectStatusLabels } from '../../../../features/projects/model'
import { formatDateTime, formatRelative } from '../../../../lib/format'

export const Route = createFileRoute('/_app/projects_/$projectId/')({
  component: ProjectOverview,
})

function ProjectOverview() {
  // Inherited from the parent route, which already loaded the project.
  const { projectQueryOptions } = Route.useRouteContext()
  const { data: project } = useSuspenseQuery(projectQueryOptions)

  return (
    <Card className="max-w-2xl">
      <CardHeader title="Details" />
      <DescriptionList
        className="px-5 pt-3 pb-5"
        items={[
          { label: 'Name', value: project.name },
          { label: 'Status', value: projectStatusLabels[project.status] },
          {
            label: 'Owner',
            value: project.owner ? (
              <Link
                to="/users/$userId"
                params={{ userId: project.owner.id }}
                className="font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                {project.owner.name}
              </Link>
            ) : (
              'Unassigned'
            ),
          },
          {
            label: 'Created',
            value: `${formatDateTime(project.createdAt)} (${formatRelative(project.createdAt)})`,
          },
          { label: 'Project ID', value: String(project.id) },
        ]}
      />
    </Card>
  )
}

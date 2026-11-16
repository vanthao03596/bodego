import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { BackButton } from '../../../../components/back-button'
import { NotFoundPanel } from '../../../../components/boundaries'
import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { ArrowLeftIcon, TrashIcon } from '../../../../components/icons'
import { ButtonLink, TabLink, Tabs } from '../../../../components/links'
import { Skeleton } from '../../../../components/ui'
import { pageTitle } from '../../../../config/app'
import { projectsResource } from '../../../../features/projects/api'
import { ProjectStatusBadge } from '../../../../features/projects/badges'
import type { Project } from '../../../../features/projects/model'
import { loadQuery } from '../../../../lib/route-loading'
import { parseIdParam } from '../../../../lib/routing'
import { errorMessage } from '../../../../lib/utils'

export const Route = createFileRoute('/_app/projects_/$projectId')({
  params: {
    parse: ({ projectId }) => ({ projectId: parseIdParam(projectId) }),
    stringify: ({ projectId }) => ({ projectId: String(projectId) }),
  },
  // Child routes inherit this context, so the tabs read the same query.
  context: ({ params: { projectId } }) => ({
    projectQueryOptions: projectsResource.queries.detail(projectId),
  }),
  // Rejects with `notFound()` for an unknown id. Returned so `head` can use the name.
  loader: ({ context }) => loadQuery(context.queryClient, context.projectQueryOptions),
  // `loaderData` outlives a failed reload (the project was deleted, say), so
  // the name is only used while the latest load succeeded.
  head: ({ match, loaderData }) => ({
    meta: [
      {
        title: pageTitle(
          match.status === 'notFound'
            ? 'Project not found'
            : (match.status === 'success' && loaderData?.name) || 'Project',
          'Projects',
        ),
      },
    ],
  }),
  pendingComponent: ProjectPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Project not found"
      description="There's no project with that ID. It may have been deleted."
      action={<ButtonLink to="/projects">All projects</ButtonLink>}
    />
  ),
  component: ProjectLayout,
})

function ProjectLayout() {
  const { projectQueryOptions } = Route.useRouteContext()
  const { data: project } = useSuspenseQuery(projectQueryOptions)

  return (
    <div className="space-y-6">
      <BackButton
        fallback={
          <ButtonLink to="/projects" variant="ghost" size="sm" className="-ml-2.5">
            <ArrowLeftIcon />
            All projects
          </ButtonLink>
        }
      />

      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {project.owner ? `Owned by ${project.owner.name}` : 'Unassigned'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProjectStatusBadge status={project.status} />
          <DeleteProjectButton project={project} />
        </div>
      </div>

      <Tabs label="Project sections">
        <TabLink
          to="/projects/$projectId"
          params={{ projectId: project.id }}
          activeOptions={{ exact: true }}
        >
          Overview
        </TabLink>
        <TabLink to="/projects/$projectId/edit" params={{ projectId: project.id }}>
          Edit
        </TabLink>
      </Tabs>

      <Outlet />
    </div>
  )
}

function DeleteProjectButton({ project }: { project: Project }) {
  const [confirming, setConfirming] = useState(false)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // The deleted project is still on screen, so its query isn't refetched.
  const remove = useMutation(projectsResource.mutations.remove(project.id))
  const busy = remove.isPending || remove.isSuccess

  return (
    <>
      <Button
        size="sm"
        className="text-red-700 dark:text-red-400"
        onClick={() => setConfirming(true)}
      >
        <TrashIcon />
        Delete
      </Button>
      {confirming && (
        <ConfirmDialog
          title={`Delete ${project.name}?`}
          description="This can't be undone."
          confirmLabel={busy ? 'Deleting' : 'Delete project'}
          pending={busy}
          error={remove.error ? errorMessage(remove.error) : undefined}
          onCancel={() => {
            setConfirming(false)
            remove.reset()
          }}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: async () => {
                // Skips the unsaved-changes prompt if the edit tab is open.
                await navigate({ to: '/projects', ignoreBlocker: true })
                // Off screen now, so dropping the cached project can't refetch
                // into a 404. Going Back to its page then shows the not-found
                // panel, never the deleted project.
                queryClient.removeQueries({
                  queryKey: projectsResource.keys.detail(project.id),
                  exact: true,
                })
              },
            })
          }
        />
      )}
    </>
  )
}

function ProjectPending() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading project">
      <Skeleton className="h-8 w-20" />
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-40" />
      </div>
      <Skeleton className="h-40 max-w-2xl" />
    </div>
  )
}

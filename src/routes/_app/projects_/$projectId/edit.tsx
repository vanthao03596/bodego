import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { ButtonLink } from '../../../../components/links'
import { projectOwnerCandidatesQuery, projectsResource } from '../../../../features/projects/api'
import { ProjectForm, ownerOptions } from '../../../../features/projects/project-form'
import { loadQuery } from '../../../../lib/route-loading'

export const Route = createFileRoute('/_app/projects_/$projectId/edit')({
  // The project itself comes from the parent route; this tab adds the users
  // the owner field offers.
  context: () => ({ ownersQueryOptions: projectOwnerCandidatesQuery }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.ownersQueryOptions)
  },
  component: EditProject,
})

function EditProject() {
  const { projectQueryOptions, ownersQueryOptions } = Route.useRouteContext()
  const { data: project } = useSuspenseQuery(projectQueryOptions)
  const { data: owners } = useSuspenseQuery(ownersQueryOptions)
  const navigate = Route.useNavigate()
  const router = useRouter()

  // Caches the saved project from the response (owner included), so the
  // overview shows the new values at once without fetching them again.
  const save = useMutation(projectsResource.mutations.update(project.id))
  const saving = save.isPending || save.isSuccess

  return (
    <ProjectForm
      initialValues={{
        name: project.name,
        status: project.status,
        ownerId: project.owner?.id ?? null,
      }}
      owners={ownerOptions(owners.items, project.owner)}
      submitLabel={saving ? 'Saving' : 'Save changes'}
      saving={saving}
      error={save.error}
      cancel={
        <ButtonLink to="/projects/$projectId" params={{ projectId: project.id }}>
          Cancel
        </ButtonLink>
      }
      onSubmit={(values) =>
        save.mutate(values, {
          onSuccess: async () => {
            // The document title comes from this project's loader data, so
            // that loader runs again (it answers from the cache). Only that
            // one; see the users edit page for why.
            await router.invalidate({
              filter: (match) =>
                match.routeId === '/_app/projects_/$projectId' &&
                match.params.projectId === project.id,
            })
            await navigate({
              to: '/projects/$projectId',
              params: { projectId: project.id },
              ignoreBlocker: true,
            })
          },
        })
      }
    />
  )
}

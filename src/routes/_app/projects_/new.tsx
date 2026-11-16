import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ArrowLeftIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { projectOwnerCandidatesQuery, projectsResource } from '../../../features/projects/api'
import type { ProjectFormValues } from '../../../features/projects/model'
import { ProjectForm } from '../../../features/projects/project-form'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/projects_/new')({
  // The form needs the users it can assign the project to, so the route loads
  // them like any other data: the page renders with the owner field filled in.
  context: () => ({ ownersQueryOptions: projectOwnerCandidatesQuery }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.ownersQueryOptions)
  },
  head: () => ({ meta: [{ title: pageTitle('New project', 'Projects') }] }),
  component: NewProjectPage,
})

const blankProject: ProjectFormValues = { name: '', status: 'planned', ownerId: null }

function NewProjectPage() {
  const { ownersQueryOptions } = Route.useRouteContext()
  const { data: owners } = useSuspenseQuery(ownersQueryOptions)
  const navigate = Route.useNavigate()

  const create = useMutation(projectsResource.mutations.create())
  const saving = create.isPending || create.isSuccess

  return (
    <div className="space-y-6">
      <ButtonLink to="/projects" variant="ghost" size="sm" className="-ml-2.5">
        <ArrowLeftIcon />
        All projects
      </ButtonLink>
      <PageHeader title="New project" description="Assign an owner now, or leave it for later." />
      <ProjectForm
        initialValues={blankProject}
        owners={owners.items}
        submitLabel={saving ? 'Creating' : 'Create project'}
        saving={saving}
        error={create.error}
        cancel={<ButtonLink to="/projects">Cancel</ButtonLink>}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: (project) =>
              navigate({
                to: '/projects/$projectId',
                params: { projectId: project.id },
                // Back from the new project returns to the list, not to an empty form.
                replace: true,
                ignoreBlocker: true,
              }),
          })
        }
      />
    </div>
  )
}

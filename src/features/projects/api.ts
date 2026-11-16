import { createResource } from '../../lib/crud/resource'
import type { Id } from '../../lib/api/types'
import { usersResource } from '../users/api'
import { projectInputSchema, projectSchema } from './model'

export const projectsResource = createResource({
  key: 'projects',
  path: '/projects',
  schema: projectSchema,
  input: { create: projectInputSchema, update: projectInputSchema },
})

/**
 * The users a project can be assigned to: the admins, few enough to fit one
 * page and a plain select. A reference with many candidates needs a search box
 * instead of loading them all.
 */
export const projectOwnerCandidatesQuery = usersResource.queries.list({
  role: 'admin',
  sort: 'name',
  dir: 'asc',
  page: 1,
  pageSize: 100,
})

/** The first few projects a user owns, for the card on that user's page. */
export const ownedProjectsPageSize = 5
export const ownedProjectsQuery = (ownerId: Id) =>
  projectsResource.queries.list({
    ownerId,
    sort: 'name',
    dir: 'asc',
    page: 1,
    pageSize: ownedProjectsPageSize,
  })

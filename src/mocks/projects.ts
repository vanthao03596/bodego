import { projectInputSchema } from '../features/projects/model'
import type { Project, ProjectInput, ProjectStatus } from '../features/projects/model'
import { ApiError } from '../lib/api/errors'
import { crudRoutes } from './crud'
import { createRandom } from './random'
import { userRows } from './users'

const DAY = 24 * 60 * 60 * 1000
const random = createRandom(20_261_116)

/** A project as stored: the owner is a reference. Responses join the user in (`present`). */
interface ProjectRow {
  id: number
  name: string
  status: ProjectStatus
  ownerId: number | null
  createdAt: string
}

const subjects = [
  'Atlas', 'Beacon', 'Cobalt', 'Delta', 'Ember', 'Falcon', 'Harbor', 'Juniper',
  'Lumen', 'Nimbus', 'Orchid', 'Quartz',
]
const kinds = ['Migration', 'Redesign', 'Launch', 'Audit', 'Rollout', 'Integration']

function createProjects(count: number): Array<ProjectRow> {
  const now = Date.now()
  const admins = userRows.filter((user) => user.role === 'admin')
  // Every subject and kind pairing, shuffled, so names are unique.
  const names = subjects
    .flatMap((subject) => kinds.map((kind) => `${subject} ${kind}`))
    .map((name) => ({ name, order: random.next() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, count)

  return names
    .map(({ name }) => ({
      name,
      status: random.weighted<ProjectStatus>([
        ['planned', 25],
        ['active', 50],
        ['completed', 25],
      ]),
      // A few start without an owner.
      ownerId: random.next() < 0.1 ? null : random.pick(admins).id,
      createdAt: new Date(now - random.between(0, 300) * DAY - random.between(0, DAY - 1)).toISOString(),
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((draft, index) => ({ id: index + 1, ...draft }))
}

const projectRows = createProjects(48)

/** A real API would reject an id that points at nothing. */
function withValidOwner(values: ProjectInput): ProjectInput {
  if (values.ownerId !== null && !userRows.some((user) => user.id === values.ownerId)) {
    throw new ApiError('Some fields are invalid.', 422, { ownerId: 'This user no longer exists.' })
  }
  return values
}

/** The join: a deleted owner simply stops matching, so the project shows as unassigned. */
function present(row: ProjectRow): Project {
  const owner = userRows.find((user) => user.id === row.ownerId)
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    owner: owner ? { id: owner.id, name: owner.name } : null,
    createdAt: row.createdAt,
  }
}

export const projectRoutes = crudRoutes({
  path: '/projects',
  label: 'Project',
  rows: projectRows,
  searchText: (project) => project.name,
  filters: ['status', 'ownerId'],
  sorts: {
    name: (project) => project.name,
    createdAt: (project) => project.createdAt,
  },
  unique: ['name'],
  create: {
    schema: projectInputSchema,
    build: (values, id) => ({ id, ...withValidOwner(values), createdAt: new Date().toISOString() }),
  },
  update: {
    schema: projectInputSchema,
    apply: (project, values) => ({ ...project, ...withValidOwner(values) }),
  },
  present,
})

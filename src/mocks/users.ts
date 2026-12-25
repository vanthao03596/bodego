import { userInputSchema, userUpdateSchema } from '../features/users/model'
import type { User, UserRole, UserStatus } from '../features/users/model'
import { crudRoutes } from './crud'
import { createRandom } from './random'

const DAY = 24 * 60 * 60 * 1000
const random = createRandom(20_261_115)

// oxfmt-ignore
const firstNames = [
  'Ava', 'Liam', 'Maya', 'Noah', 'Zoe', 'Ethan', 'Isla', 'Lucas', 'Nora', 'Owen',
  'Ruby', 'Felix', 'Hana', 'Leo', 'Mila', 'Arjun', 'Sofia', 'Kai', 'Elena', 'Omar',
  'Priya', 'Jonas', 'Chloe', 'Mateo',
]
// oxfmt-ignore
const lastNames = [
  'Nguyen', 'Patel', 'Garcia', 'Kim', 'Müller', 'Rossi', 'Okafor', 'Silva', 'Cohen',
  'Tanaka', 'Dubois', 'Larsen', 'Novak', 'Haddad', 'Walsh', 'Moreno', 'Ivanova',
  'Chen', 'Kowalski', 'Andersen',
]
const domains = ['example.com', 'mail.test', 'company.test']

function createUsers(count: number): Array<User> {
  const now = Date.now()
  const handles = new Map<string, number>()

  const drafts = Array.from({ length: count }, () => {
    const first = random.pick(firstNames)
    const last = random.pick(lastNames)
    const handle = `${first}.${last}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    const seen = (handles.get(handle) ?? 0) + 1
    handles.set(handle, seen)
    // Skewed toward recent sign-ups, so the dashboard shows a growing user base.
    const daysAgo = Math.floor(365 * random.next() ** 1.8)

    return {
      name: `${first} ${last}`,
      email: `${seen > 1 ? `${handle}${seen}` : handle}@${random.pick(domains)}`,
      role: random.weighted<UserRole>([
        ['admin', 5],
        ['editor', 25],
        ['viewer', 70],
      ]),
      status: random.weighted<UserStatus>([
        ['active', 80],
        ['invited', 12],
        ['disabled', 8],
      ]),
      createdAt: new Date(now - daysAgo * DAY - random.between(0, DAY - 1)).toISOString(),
    }
  })

  // Ids go up with creation time, as they would in a real database.
  return drafts
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((draft, index) => ({ id: index + 1, ...draft }))
}

/** The users table. Other mocks (auth, dashboard) read it too. */
export const userRows = createUsers(400)

export const userRoutes = crudRoutes({
  path: '/users',
  label: 'User',
  rows: userRows,
  searchText: (user) => `${user.name} ${user.email}`,
  filters: ['role', 'status'],
  sorts: {
    name: (user) => user.name,
    email: (user) => user.email,
    createdAt: (user) => user.createdAt,
  },
  unique: ['email'],
  create: {
    schema: userInputSchema,
    build: (values, id) => ({ id, ...values, createdAt: new Date().toISOString() }),
  },
  update: {
    schema: userUpdateSchema,
    apply: (user, values) => ({ ...user, ...values }),
  },
})

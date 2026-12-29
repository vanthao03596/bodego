import { createResource } from '../../lib/crud/resource'
import { userSchema } from './model'
import type { User, UserInput } from './model'

export const usersResource = createResource<User, UserInput, Partial<UserInput>>({
  key: 'users',
  path: '/users',
  schema: userSchema,
})

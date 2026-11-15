import { createResource } from '../../lib/crud/resource'
import { userInputSchema, userSchema } from './model'

export const usersResource = createResource({
  key: 'users',
  path: '/users',
  schema: userSchema,
  input: { create: userInputSchema, update: userInputSchema },
})

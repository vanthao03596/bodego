import { createResource } from '../../lib/crud/resource'
import { userInputSchema, userSchema, userUpdateSchema } from './model'

export const usersResource = createResource({
  key: 'users',
  path: '/users',
  schema: userSchema,
  input: { create: userInputSchema, update: userUpdateSchema },
})

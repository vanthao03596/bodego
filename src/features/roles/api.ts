import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'

export const roleSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string(),
  /** May do everything, and can't be changed. */
  admin: z.boolean(),
  /** Empty for the admin role. */
  permissions: z.array(z.string()),
  memberCount: z.number().int(),
})
export type Role = z.infer<typeof roleSchema>

export const rolesResource = createResource<Role>({
  key: 'roles',
  path: '/roles',
  schema: roleSchema,
})

export const allRolesQuery = rolesResource.queries.list({ pageSize: 100 })

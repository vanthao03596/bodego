import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'
import { m } from '../../lib/text'

const roleSchema = z.object({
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

export const roleInputSchema = z.object({
  name: z.string().trim().min(1, m.enter_name()).max(80, m.enter_up_to_80_characters()),
  description: z.string().trim().max(300, m.roles_enter_up_to_300_characters()),
  permissions: z.array(z.string()),
})
export type RoleInput = z.output<typeof roleInputSchema>

export const rolesResource = createResource<Role, RoleInput, Partial<RoleInput>>({
  key: 'roles',
  path: '/roles',
  schema: roleSchema,
})

export const allRolesQuery = rolesResource.queries.list({ pageSize: 100 })

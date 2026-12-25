import { z } from 'zod'

/*
 * Everything the app knows about a user, in one place: the shape the API
 * returns, the payload it accepts, and the labels the UI shows. The mock API
 * validates request bodies with the same schemas.
 */

export const userRoles = ['admin', 'editor', 'viewer'] as const
export type UserRole = (typeof userRoles)[number]

export const userStatuses = ['active', 'invited', 'disabled'] as const
export type UserStatus = (typeof userStatuses)[number]

export const userSortKeys = ['name', 'email', 'createdAt'] as const
export type UserSortKey = (typeof userSortKeys)[number]

export const userSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string(),
  role: z.enum(userRoles),
  status: z.enum(userStatuses),
  createdAt: z.string(),
})
export type User = z.infer<typeof userSchema>

/** What create sends. The form validates with it too. */
export const userInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Enter at least 2 characters.')
    .max(80, 'Keep it under 80 characters.'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
  role: z.enum(userRoles),
  status: z.enum(userStatuses),
})
export type UserInput = z.output<typeof userInputSchema>
export type UserFormValues = z.input<typeof userInputSchema>

/** What update sends: only the fields that changed. */
export const userUpdateSchema = userInputSchema.partial()
export type UserUpdate = z.output<typeof userUpdateSchema>

export const userRoleLabels: Record<UserRole, string> = {
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
}

export const userStatusLabels: Record<UserStatus, string> = {
  active: 'Active',
  invited: 'Invited',
  disabled: 'Disabled',
}

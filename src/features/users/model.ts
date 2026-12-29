import { z } from 'zod'
import { m } from '../../lib/text'

export const userStatuses = ['active', 'invited', 'disabled'] as const
export type UserStatus = (typeof userStatuses)[number]

export const userSortKeys = ['name', 'email', 'createdAt'] as const
export type UserSortKey = (typeof userSortKeys)[number]

export const userSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string(),
  roleId: z.number().int(),
  /** The role's name. */
  role: z.string(),
  admin: z.boolean(),
  status: z.enum(userStatuses),
  createdAt: z.string(),
})
export type User = z.infer<typeof userSchema>

/** What create sends. The form validates with it too. */
export const userInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, m.users_enter_at_least_2_characters())
    .max(80, m.enter_up_to_80_characters()),
  email: z.string().trim().toLowerCase().pipe(z.email(m.enter_valid_email_address())),
  roleId: z.number().int().positive(m.users_choose_role_sentence()),
  status: z.enum(userStatuses),
})
export type UserInput = z.output<typeof userInputSchema>
export type UserFormValues = z.input<typeof userInputSchema>

export const userStatusLabels: Record<UserStatus, string> = {
  active: m.users_active(),
  invited: m.users_invited(),
  disabled: m.users_turned_off(),
}

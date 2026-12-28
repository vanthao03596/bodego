import { z } from 'zod'
import { t } from '../../lib/text'

/*
 * Everything the app knows about a user, in one place: the shape the API
 * returns, the payload it accepts, and the labels the UI shows.
 */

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
  name: z.string().trim().min(2, t('Nhập ít nhất 2 ký tự.')).max(80, t('Nhập tối đa 80 ký tự.')),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email(t('Nhập địa chỉ email hợp lệ.'))),
  roleId: z.number().int().positive(t('Chọn vai trò.')),
  status: z.enum(userStatuses),
})
export type UserInput = z.output<typeof userInputSchema>
export type UserFormValues = z.input<typeof userInputSchema>

/** What update sends: only the fields that changed. */
export const userUpdateSchema = userInputSchema.partial()
export type UserUpdate = z.output<typeof userUpdateSchema>

export const userStatusLabels: Record<UserStatus, string> = {
  active: t('Đang hoạt động'),
  invited: t('Đã mời'),
  disabled: t('Đã tắt'),
}

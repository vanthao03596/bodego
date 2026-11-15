import { z } from 'zod'

import { ApiError } from '../lib/api/errors'
import type { Session } from '../lib/auth/session'
import { route } from './server'
import { userRows } from './users'

const credentialsSchema = z.object({ email: z.email(), password: z.string().min(1) })

function nameFromEmail(email: string) {
  return email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export const authRoutes = [
  // Any email and password sign in. A seeded user's email signs in as that user,
  // unless the account is disabled.
  route(
    'POST',
    '/auth/login',
    ({ body }): Session => {
      const parsed = credentialsSchema.safeParse(body)
      if (!parsed.success) throw new ApiError('Enter an email address and a password.', 422)

      const email = parsed.data.email.toLowerCase()
      const known = userRows.find((user) => user.email === email)
      if (known?.status === 'disabled') throw new ApiError('This account is disabled.', 403)

      return {
        token: `mock-${Math.random().toString(36).slice(2)}`,
        user: { id: known?.id ?? 0, name: known?.name ?? (nameFromEmail(email) || email), email },
      }
    },
    { public: true },
  ),
]

import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { z } from 'zod'

import { Button } from '../components/button'
import { TextField } from '../components/form-fields'
import { Spinner } from '../components/ui'
import { appConfig, pageTitle } from '../config/app'
import { env } from '../config/env'
import { homeLink } from '../config/navigation'
import { auth, useSessionUser } from '../lib/auth/auth'
import { safeRedirectPath } from '../lib/routing'
import { errorMessage } from '../lib/utils'

const loginSearchSchema = z.object({
  /** Where to go after signing in. Set by the `_app` guard; validated before use. */
  redirect: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: ({ context, search }) => {
    if (!context.auth.isAuthenticated()) return
    // The one place that decides where a signed-in user lands. Signing in
    // just invalidates the router, which re-runs this guard.
    const destination = safeRedirectPath(search.redirect)
    throw destination
      ? redirect({ href: destination, replace: true })
      : redirect({ ...homeLink, replace: true })
  },
  head: () => ({ meta: [{ title: pageTitle('Sign in') }] }),
  component: LoginPage,
})

function LoginPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const search = Route.useSearch()
  const user = useSessionUser()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = data.get('email')
    const password = data.get('password')
    if (typeof email !== 'string' || typeof password !== 'string') return

    setSubmitting(true)
    setError(null)
    try {
      await auth.login({ email: email.trim(), password })
      // Nothing cached from an earlier session may show to this one.
      queryClient.clear()
      router.clearCache()
      await router.invalidate()
    } catch (cause) {
      setError(errorMessage(cause))
      setSubmitting(false)
    }
  }

  const busy = submitting || user !== null

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">{appConfig.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
          {search.redirect
            ? 'Sign in to continue to the page you asked for.'
            : 'Sign in with your work account.'}
          {env.useMockApi && ' The mock API accepts any email and password.'}
        </p>

        <form onSubmit={onSubmit} className="mt-6 grid gap-4">
          <fieldset disabled={busy} className="grid gap-4">
            <TextField
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              required
              autoFocus
            />
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy && <Spinner className="size-3.5" />}
            {busy ? 'Signing in' : 'Sign in'}
          </Button>
        </form>
      </div>
    </main>
  )
}

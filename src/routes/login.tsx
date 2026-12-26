import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import { ButtonAnchor } from '../components/links'
import { Spinner } from '../components/ui'
import { appConfig, pageTitle } from '../config/app'
import { homeLink } from '../config/navigation'
import { auth, useSessionUser } from '../lib/auth/auth'
import { safeRedirectPath } from '../lib/routing'

const loginErrors = {
  failed: "Signing in didn't work. Try again.",
  no_access: "This account doesn't have access. Ask an admin to add your email address.",
}

const loginSearchSchema = z.object({
  /** Where to go after signing in. Set by the `_app` guard; validated before use. */
  redirect: z.string().optional().catch(undefined),
  /** Set by the API when a login fails. */
  error: z.enum(['failed', 'no_access']).optional().catch(undefined),
})

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    await context.auth.load()
    if (!context.auth.isAuthenticated()) return
    const destination = safeRedirectPath(search.redirect)
    throw destination
      ? redirect({ href: destination, replace: true })
      : redirect({ ...homeLink, replace: true })
  },
  head: () => ({ meta: [{ title: pageTitle('Sign in') }] }),
  component: LoginPage,
})

function LoginPage() {
  const search = Route.useSearch()
  const user = useSessionUser()
  const [leaving, setLeaving] = useState(false)
  const busy = leaving || user !== null

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">{appConfig.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
          {search.redirect
            ? 'Sign in to continue to the page you asked for.'
            : 'Sign in with your work account.'}
        </p>
        {search.error && (
          <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
            {loginErrors[search.error]}
          </p>
        )}
        {/* Not a router link: the API sends the browser on to the identity provider. */}
        <ButtonAnchor
          variant="primary"
          className="mt-6 w-full"
          href={auth.loginUrl(safeRedirectPath(search.redirect) ?? '/')}
          onClick={() => setLeaving(true)}
        >
          {busy && <Spinner className="size-3.5" />}
          {busy ? 'Signing in' : 'Continue to sign in'}
        </ButtonAnchor>
      </div>
    </main>
  )
}

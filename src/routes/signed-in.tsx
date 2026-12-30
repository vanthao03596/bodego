import { createFileRoute, redirect } from '@tanstack/react-router'
import { useEffect } from 'react'

import { ButtonLink } from '../components/links'
import { appConfig, pageTitle } from '../config/app'
import { homeLink } from '../config/navigation'
import { m } from '../lib/text'

/**
 * Where signing in beside a page with unsaved work ends: see `session-ended.tsx`. Loading who is
 * signed in tells the tab with that page.
 */
export const Route = createFileRoute('/signed-in')({
  beforeLoad: async ({ context }) => {
    await context.auth.load()
    if (!context.auth.isAuthenticated()) throw redirect({ to: '/login', replace: true })
  },
  head: () => ({ meta: [{ title: pageTitle(m.signed_in()) }] }),
  component: SignedInPage,
})

function SignedInPage() {
  // Some browsers don't let it, then the person does.
  useEffect(() => window.close(), [])

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <p className="text-sm font-semibold text-link">{appConfig.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{m.signed_in()}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{m.signed_in_go_back()}</p>
        <ButtonLink {...homeLink} className="mt-6 w-full">
          {m.signed_in_home()}
        </ButtonLink>
      </div>
    </main>
  )
}

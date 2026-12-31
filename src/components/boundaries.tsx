import { useQueryErrorResetBoundary } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import type { ErrorComponentProps } from '@tanstack/react-router'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { homeLink } from '../config/navigation'
import { ApiError } from '../lib/api/errors'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { RefreshIcon } from './icons'
import { ButtonLink } from './links'
import { Spinner } from './ui'
import { m } from '../lib/text'

/**
 * Default error boundary for every route. Because boundaries are per route, a
 * failing loader only replaces its own part of the page; layouts above it
 * (navigation, toolbars) keep working.
 */
export function RouteErrorPanel({ error }: ErrorComponentProps) {
  const router = useRouter()
  const queryErrorResetBoundary = useQueryErrorResetBoundary()

  // Lets a failed query fetch again the next time a component reads it, whether
  // that's after "Try again" or after navigating away and back.
  useEffect(() => {
    queryErrorResetBoundary.reset()
  }, [queryErrorResetBoundary])

  if (error instanceof ApiError && error.status === 403) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-border bg-surface px-6 py-10 text-center"
      >
        <h2 className="text-lg font-semibold">{m.you_cant_see_this_page()}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{errorMessage(error)}</p>
        <div className="mt-5">
          <ButtonLink {...homeLink}>{m.go_to_overview()}</ButtonLink>
        </div>
      </div>
    )
  }
  return (
    <div role="alert" className="rounded-lg border border-danger/25 bg-danger-subtle p-card">
      <h2 className="font-semibold text-danger">
        {error instanceof ApiError ? m.this_part_didnt_load() : m.something_went_wrong()}
      </h2>
      <p className="mt-1 text-sm text-danger">{errorMessage(error)}</p>
      <Button
        className="mt-4"
        // Re-runs the loaders, which refetch the failed queries (cached ones
        // return at once). The new match also resets this boundary.
        onClick={() => router.invalidate()}
      >
        <RefreshIcon className="size-3.5" />
        {m.try_again()}
      </Button>
    </div>
  )
}

/** Last-resort boundary on the root route, for errors no route below handled. */
export function RootErrorScreen({ error }: ErrorComponentProps) {
  return (
    <FullScreenMessage
      title={m.app_hit_unexpected_error()}
      description={errorMessage(error)}
      action={
        <Button variant="primary" onClick={() => window.location.reload()}>
          {m.reload_page()}
        </Button>
      }
    />
  )
}

export function NotFoundPanel({
  title = m.page_not_found(),
  description = m.page_youre_looking_for_doesnt(),
  action,
}: {
  title?: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-surface px-6 py-10 text-center">
      <p className="text-sm font-semibold text-link">404</p>
      <h2 className="mt-1 text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      <div className="mt-5">
        {action ?? <ButtonLink {...homeLink}>{m.go_to_overview()}</ButtonLink>}
      </div>
    </div>
  )
}

export function NotFoundScreen() {
  return (
    <FullScreenMessage
      title={m.page_not_found()}
      description={m.address_may_be_mistyped()}
      action={
        <ButtonLink {...homeLink} variant="primary">
          {m.go_to_overview()}
        </ButtonLink>
      }
    />
  )
}

export function PendingPanel() {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"
    >
      <Spinner />
      {m.loading()}
    </div>
  )
}

export function FullScreenMessage({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action: ReactNode
}) {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-muted-foreground">{description}</p>
        <div className="mt-6">{action}</div>
      </div>
    </main>
  )
}

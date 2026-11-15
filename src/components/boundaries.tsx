import { useQueryErrorResetBoundary } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import type { ErrorComponentProps } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { homeLink } from '../config/navigation'
import { ApiError } from '../lib/api/errors'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { RefreshIcon } from './icons'
import { ButtonLink } from './links'
import { Spinner } from './ui'

/**
 * Default error boundary for every route. Because boundaries are per route, a
 * failing loader only replaces its own part of the page; layouts above it
 * (navigation, toolbars) keep working.
 */
export function RouteErrorPanel({ error }: ErrorComponentProps) {
  const router = useRouter()
  const queryErrorResetBoundary = useQueryErrorResetBoundary()
  const [retrying, setRetrying] = useState(false)

  // Lets a failed query fetch again the next time a component reads it, whether
  // that's after "Try again" or after navigating away and back.
  useEffect(() => {
    queryErrorResetBoundary.reset()
  }, [queryErrorResetBoundary])

  const retry = async () => {
    setRetrying(true)
    try {
      // Re-runs the loaders, which refetch the failed queries (cached ones
      // return at once). The new match also resets this boundary.
      await router.invalidate()
    } finally {
      setRetrying(false)
    }
  }

  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-5 dark:border-red-900/70 dark:bg-red-950/40"
    >
      <h2 className="font-semibold text-red-900 dark:text-red-200">
        {error instanceof ApiError ? 'This section could not be loaded' : 'Something went wrong'}
      </h2>
      <p className="mt-1 text-sm text-red-800 dark:text-red-300">{errorMessage(error)}</p>
      <Button className="mt-4" size="sm" onClick={retry} disabled={retrying}>
        {retrying ? <Spinner className="size-3.5" /> : <RefreshIcon className="size-3.5" />}
        Try again
      </Button>
    </div>
  )
}

/** Last-resort boundary on the root route, for errors no route below handled. */
export function RootErrorScreen({ error }: ErrorComponentProps) {
  return (
    <FullScreenMessage
      title="The app hit an unexpected error"
      description={errorMessage(error)}
      action={
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload the page
        </Button>
      }
    />
  )
}

export function NotFoundPanel({
  title = 'Page not found',
  description = 'The page you were looking for does not exist or has moved.',
  action,
}: {
  title?: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-6 py-10 text-center dark:border-gray-800 dark:bg-gray-900">
      <p className="text-sm font-semibold text-blue-600 dark:text-blue-400">404</p>
      <h2 className="mt-1 text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{description}</p>
      <div className="mt-5">
        {action ?? (
          <ButtonLink {...homeLink} variant="secondary">
            Go to the home page
          </ButtonLink>
        )}
      </div>
    </div>
  )
}

export function NotFoundScreen() {
  return (
    <FullScreenMessage
      title="Page not found"
      description="The address may be mistyped, or the page has moved."
      action={
        <ButtonLink {...homeLink} variant="primary">
          Go to the home page
        </ButtonLink>
      }
    />
  )
}

export function PendingPanel() {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500 dark:text-gray-400"
    >
      <Spinner />
      Loading
    </div>
  )
}

function FullScreenMessage({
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
        <p className="mt-2 text-gray-600 dark:text-gray-400">{description}</p>
        <div className="mt-6">{action}</div>
      </div>
    </main>
  )
}

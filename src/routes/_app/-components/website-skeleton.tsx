import { useCanGoBack, useRouter } from '@tanstack/react-router'
import type { ErrorComponentProps } from '@tanstack/react-router'

import { RouteErrorPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ArrowLeftIcon } from '../../../components/icons'
import { Skeleton } from '../../../components/ui'
import { m } from '../../../lib/text'
import { cn } from '../../../lib/utils'

/*
 * What is on the screen when the editor isn't there. Not in one file with it: what a route shows
 * while it's loading, or instead of its page, is in the first file that the panel loads.
 */

/** The settings, on the left or on all of a phone. */
export const side = 'w-full shrink-0 overflow-y-auto scroll-py-16 border-border bg-surface'
export const sideWidth = 'md:w-85'

export function ExitButton() {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  return (
    <Button
      variant="ghost"
      aria-label={m.website_exit()}
      title={m.website_exit()}
      onClick={() => {
        if (canGoBack) router.history.back()
        else void router.navigate({ to: '/' })
      }}
    >
      <ArrowLeftIcon />
    </Button>
  )
}

/** The editor before it knows what is on the page. */
export function WebsiteSkeleton({ title }: { title?: string }) {
  return (
    <div data-whole-screen className="flex h-dvh flex-col">
      <header className="flex min-h-14 items-center gap-2 border-b border-border bg-surface px-2 sm:px-3">
        <ExitButton />
        {title ? (
          <h1 className="text-sm font-semibold">{title}</h1>
        ) : (
          <Skeleton className="h-5 w-32" />
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        <div className={cn(side, sideWidth, 'space-y-3 p-4 md:border-r')}>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <Skeleton key={row} className="h-12" />
          ))}
        </div>
        <div className="flex-1 bg-canvas max-md:hidden" />
      </div>
    </div>
  )
}

/** The editor's page has no frame of the panel around it, so the message brings its own space. */
export function WebsiteError(props: ErrorComponentProps) {
  return (
    <main className="p-4 sm:p-8">
      <RouteErrorPanel {...props} />
    </main>
  )
}

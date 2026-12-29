import { useRouterState } from '@tanstack/react-router'

import { cn } from '../../lib/utils'
import { t } from '../../lib/text'

/** A thin bar across the top of the window while any navigation is loading. */
export function NavigationProgress() {
  const isPending = useRouterState({ select: (state) => state.status === 'pending' })

  return (
    <>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity duration-200',
          // The delay keeps instant (preloaded) navigations from flashing the bar.
          isPending ? 'opacity-100 delay-150' : 'opacity-0',
        )}
      >
        <div className="h-full w-1/3 animate-progress bg-primary" />
      </div>
      <span role="status" className="sr-only">
        {isPending ? t('Đang tải') : ''}
      </span>
    </>
  )
}

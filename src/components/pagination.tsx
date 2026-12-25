import { Fragment } from 'react'
import type { ReactNode } from 'react'

import { cn } from '../lib/utils'
import { ChevronLeftIcon, ChevronRightIcon } from './icons'

/** Props to spread onto the caller's `<Link>`. */
export interface PageLinkProps {
  className: string
  children: ReactNode
  'aria-current'?: 'page'
  // Only an exact URL match counts as active. The router's default (partial
  // match) would mark the link to page 1 as current on every other page.
  activeOptions: { exact: true }
}

export interface PaginationProps {
  page: number
  pageCount: number
  /**
   * Renders the `<Link>` for one page. The caller writes the link with its own
   * route's `from` and `search`, so the page param is type-checked there; this
   * component only decides which pages to show and how they look.
   */
  renderLink: (page: number, props: PageLinkProps) => ReactNode
}

/** Page numbers to show: the ends, the neighbourhood of the current page, and gaps. */
function pageWindow(page: number, pageCount: number): Array<number | 'gap'> {
  const wanted = new Set([1, pageCount, page - 1, page, page + 1])
  if (page <= 3) [2, 3, 4].forEach((n) => wanted.add(n))
  if (page >= pageCount - 2)
    [pageCount - 3, pageCount - 2, pageCount - 1].forEach((n) => wanted.add(n))

  const pages = [...wanted].filter((n) => n >= 1 && n <= pageCount).sort((a, b) => a - b)
  return pages.flatMap((n, index) => (index > 0 && n - pages[index - 1] > 1 ? ['gap', n] : [n]))
}

const itemStyles =
  'inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm tabular-nums'

export function Pagination({ page, pageCount, renderLink }: PaginationProps) {
  if (pageCount <= 1) return null

  const step = (target: number, label: string, icon: ReactNode) =>
    target < 1 || target > pageCount ? (
      <span aria-disabled="true" className={cn(itemStyles, 'text-gray-300 dark:text-gray-700')}>
        {icon}
        <span className="sr-only">{label}</span>
      </span>
    ) : (
      renderLink(target, {
        activeOptions: { exact: true },
        className: cn(
          itemStyles,
          'text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800',
        ),
        children: (
          <>
            {icon}
            <span className="sr-only">{label}</span>
          </>
        ),
      })
    )

  return (
    <nav aria-label="Pagination" className="flex items-center gap-1">
      {step(page - 1, 'Previous page', <ChevronLeftIcon />)}
      {pageWindow(page, pageCount).map((entry, index) =>
        entry === 'gap' ? (
          <span key={`gap-${index}`} aria-hidden="true" className={cn(itemStyles, 'text-gray-400')}>
            ...
          </span>
        ) : (
          <Fragment key={entry}>
            {renderLink(entry, {
              activeOptions: { exact: true },
              'aria-current': entry === page ? 'page' : undefined,
              className: cn(
                itemStyles,
                entry === page
                  ? 'bg-blue-600 font-medium text-white dark:bg-blue-500'
                  : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
              ),
              children: entry,
            })}
          </Fragment>
        ),
      )}
      {step(page + 1, 'Next page', <ChevronRightIcon />)}
    </nav>
  )
}

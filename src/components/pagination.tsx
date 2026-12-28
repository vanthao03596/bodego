import { Link, createLink, useRouter } from '@tanstack/react-router'
import {
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
  Pagination as UiPagination,
} from '@ui-sdk/react/pagination'
import type { ComponentProps } from 'react'
import { t } from '../lib/text'

/** The current page of the list in the URL, whichever route it's on, with another `page`. */
const toPage = (page: number) =>
  ({ to: '.', search: (prev: object) => ({ ...prev, page }) as never }) as const

// Only an exact URL match counts as active. The router's default (partial
// match) would mark the link to page 1 as current on every other page.
const activeOptions = { exact: true }

// At either end this links to the current page, and the router would mark it as such.
const StepLink = createLink(function StepAnchor({
  'aria-current': _ariaCurrent,
  children,
  ...props
}: ComponentProps<'a'>) {
  return <a {...props}>{children}</a>
})

/** Links to the pages of a list whose page is in the URL (see `createListSearch`). */
export function Pagination({ page, pageCount }: { page: number; pageCount: number }) {
  const router = useRouter()
  if (pageCount <= 1) return null

  return (
    <UiPagination
      aria-label={t('Phân trang')}
      page={page}
      pageCount={pageCount}
      getHref={(target) => router.buildLocation(toPage(target)).href}
    >
      <PaginationList>
        {({ items }) => (
          <>
            <PaginationItem>
              <PaginationPrevious
                aria-label={t('Trang trước')}
                render={(props, state) => <StepLink {...props} {...toPage(state.page)} />}
              />
            </PaginationItem>
            {items.map((item) => (
              <PaginationItem key={item}>
                {typeof item === 'number' ? (
                  <PaginationLink
                    page={item}
                    render={<Link {...toPage(item)} activeOptions={activeOptions} />}
                  />
                ) : (
                  <PaginationEllipsis />
                )}
              </PaginationItem>
            ))}
            <PaginationItem>
              <PaginationNext
                aria-label={t('Trang sau')}
                render={(props, state) => <StepLink {...props} {...toPage(state.page)} />}
              />
            </PaginationItem>
          </>
        )}
      </PaginationList>
    </UiPagination>
  )
}

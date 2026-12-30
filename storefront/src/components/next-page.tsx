import { useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useState } from 'react'

import { useShop } from '../lib/use-shop'

/** How long the page before stays, in milliseconds. A page that is faster just appears. */
const PATIENCE = 300

/** Without the slash that some routes end with. */
const plain = (path = '/') => path.replace(/(?<=.)\/$/, '')

/**
 * What people see while they go from page to page. The page before stays, and when the next one takes
 * long, its skeleton takes over. Filters and sorting lead to the same page, which keeps what it had.
 */
export function useNextPage() {
  const router = useRouter()
  const { shop } = useShop()
  const [late, setLate] = useState(false)
  const [skeletons, setSkeletons] = useState<typeof import('./page-skeleton')>()
  const location = useRouterState({ select: (state) => state.location })
  const shown = useRouterState({ select: ({ matches }) => plain(matches.at(-1)?.pathname) })
  const loading = useRouterState({ select: ({ isLoading }) => isLoading })
  const next = plain(location.pathname)
  const waiting = loading && next !== shown

  useEffect(() => {
    // Not before the first page has everything it needs. Without them, the page before just stays.
    const load = () => {
      import('./page-skeleton').then(setSkeletons, () => undefined)
    }
    if (document.readyState === 'complete') load()
    else window.addEventListener('load', load, { once: true })
    return () => window.removeEventListener('load', load)
  }, [])
  useEffect(() => {
    if (!waiting) return undefined
    const timer = setTimeout(() => setLate(true), PATIENCE)
    return () => {
      clearTimeout(timer)
      setLate(false)
    }
  }, [waiting])

  const match = waiting && late ? router.matchRoutes(location).at(-1) : undefined
  const skeleton = match && skeletons?.pageSkeleton(match, location, shop)
  const replaced = skeleton !== undefined

  useLayoutEffect(() => {
    if (!replaced) return undefined
    // The router keeps how far down each of its pages was, and this isn't one of them.
    const ignore = (event: Event) => {
      if (event.target === document) event.stopPropagation()
    }
    window.addEventListener('scroll', ignore, true)
    window.scrollTo(0, 0)
    return () => window.removeEventListener('scroll', ignore, true)
  }, [replaced])

  return {
    /** The path of the page that people see, or of the one that its skeleton stands for. */
    path: replaced ? next : shown,
    skeleton,
  }
}

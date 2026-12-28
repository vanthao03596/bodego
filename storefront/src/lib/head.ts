import type { Site } from '../server/env.server'
import { publicPath } from './addresses'

interface Page {
  title: string | undefined
  /** The route's address, without filters: search engines count all of them as this one. */
  path: string
  description?: string
  image?: string
  /** Keeps the page out of search results. */
  hidden?: boolean
}

/** The `<head>` of a page. The matches bring the shop's name, which the root route loaded. */
export function pageHead(matches: ReadonlyArray<{ loaderData?: unknown }>, page: Page) {
  const site = (matches[0]?.loaderData as { site?: Site } | undefined)?.site
  const url = site?.url && !page.hidden ? site.url + publicPath(page.path) : undefined
  const title = [page.title, site?.name].filter(Boolean).join(' | ')
  return {
    meta: [
      { title },
      { property: 'og:title', content: page.title ?? title },
      ...(page.description
        ? [
            { name: 'description', content: page.description },
            { property: 'og:description', content: page.description },
          ]
        : []),
      ...(page.image && site?.url
        ? [{ property: 'og:image', content: site.url + page.image }]
        : []),
      ...(page.hidden ? [{ name: 'robots', content: 'noindex' }] : []),
      ...(url ? [{ property: 'og:url', content: url }] : []),
    ],
    links: url ? [{ rel: 'canonical', href: url }] : [],
  }
}

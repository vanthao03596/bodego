import type { Site } from '../server/env.server'

interface Page {
  title: string | undefined
  /** The page's own address, without filters: search engines count all of them as this one. */
  path: string
  description?: string
  image?: string
  /** Keeps the page out of search results. */
  hidden?: boolean
}

/** The `<head>` of a page. The matches bring the shop's name, which the root route loaded. */
export function pageHead(matches: ReadonlyArray<{ loaderData?: unknown }>, page: Page) {
  const site = (matches[0]?.loaderData as { site?: Site } | undefined)?.site
  const url = site?.url ?? ''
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
      ...(page.image && url ? [{ property: 'og:image', content: url + page.image }] : []),
      ...(page.hidden ? [{ name: 'robots', content: 'noindex' }] : []),
      ...(url && !page.hidden ? [{ property: 'og:url', content: url + page.path }] : []),
    ],
    links: url && !page.hidden ? [{ rel: 'canonical', href: url + page.path }] : [],
  }
}

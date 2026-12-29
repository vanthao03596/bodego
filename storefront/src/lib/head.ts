import type { Site } from '../server/env.server'
import { getLocale, locales } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'
import { publicPath } from './addresses'
import { shopLanguage } from './language'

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
  const at = (language: Locale) => (site?.url ?? '') + publicPath(page.path, language)
  const url = site?.url && !page.hidden ? at(getLocale()) : undefined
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
    links: url
      ? [
          { rel: 'canonical', href: url },
          // Search engines show people the one in their language.
          ...locales.map((one) => ({ rel: 'alternate', hrefLang: one, href: at(one) })),
          { rel: 'alternate', hrefLang: 'x-default', href: at(shopLanguage()) },
        ]
      : [],
  }
}

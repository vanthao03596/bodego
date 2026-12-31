import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

import { parseUrl } from '../../src/lib/url'
import { languageHeader } from './lib/language'
import { getLocale } from './paraglide/runtime'

/** The answers of server functions are in the language of the page that asks: see `src/server.ts`. */
const language = createMiddleware({ type: 'function' }).client(({ next }) =>
  next({ headers: { [languageHeader]: getLocale() } }),
)

/**
 * Whether a page of this website sent the request, for browsers that only say so with `Origin`, such as
 * Safari before 16.4. Start would compare the whole address, but behind a proxy that does the https,
 * the request gets here with http.
 */
export const isOwnPage = (origin: string, request: Request) =>
  parseUrl(origin)?.host === new URL(request.url).host

export const startInstance = createStart(() => ({
  requestMiddleware: [
    // Start only adds this by itself to a website without this file.
    createCsrfMiddleware({
      filter: ({ handlerType }) => handlerType === 'serverFn',
      origin: (origin, { request }) => isOwnPage(origin, request),
    }),
  ],
  functionMiddleware: [language],
}))

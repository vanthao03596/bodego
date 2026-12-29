import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

import { languageHeader } from './lib/language'
import { getLocale } from './paraglide/runtime'

/** The answers of server functions are in the language of the page that asks: see `src/server.ts`. */
const language = createMiddleware({ type: 'function' }).client(({ next }) =>
  next({ headers: { [languageHeader]: getLocale() } }),
)

export const startInstance = createStart(() => ({
  requestMiddleware: [
    // Start only adds this by itself to a website without this file.
    createCsrfMiddleware({ filter: ({ handlerType }) => handlerType === 'serverFn' }),
  ],
  functionMiddleware: [language],
}))

import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

import { shopSchema } from './lib/shop'
import { speak } from './messages'
import { shared } from './server/shared.server'

/** Every page, form and file is in the language that the shop chose in its panel. */
const language = createMiddleware().server(async ({ next }) => {
  try {
    speak((await shared('/shop', shopSchema)).language)
  } catch {
    // The language stays as it was. The page itself says that something is wrong.
  }
  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [
    // Start only adds this by itself to a website without this file.
    createCsrfMiddleware({ filter: ({ handlerType }) => handlerType === 'serverFn' }),
    language,
  ],
}))

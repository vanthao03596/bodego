import handler from '@tanstack/react-start/server-entry'

import { languageOf } from './lib/addresses'
import { languageHeader, setShopLanguage } from './lib/language'
import { shopSchema } from './lib/shop'
import { defineCustomServerStrategy } from './paraglide/runtime'
import { paraglideMiddleware } from './paraglide/server'
import { shared } from './server/shared.server'

/** The language of a request, for `getLocale()` and every message while it is answered. */
defineCustomServerStrategy('custom-address', {
  getLocale: async (request) => {
    try {
      setShopLanguage((await shared('/shop', shopSchema)).language)
    } catch {
      // It stays as it was. The page itself says that something is wrong.
    }
    if (!request) return undefined
    return request.headers.get(languageHeader) ?? languageOf(new URL(request.url).pathname)
  },
})

export default {
  fetch: (request: Request) => paraglideMiddleware(request, () => handler.fetch(request)),
}

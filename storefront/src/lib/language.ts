import { baseLocale, defineCustomClientStrategy, toLocale } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'

/**
 * Which language a page is in. Its address says so: `/en/products` is in English, and one without a
 * language in front is in the one that the shop chose in its panel. That's why Paraglide's own
 * `url` strategy isn't used here: it has to know all addresses when the website is built.
 *
 * On the server, `src/server.ts` finds the language of each request. A browser finds both in the
 * page. They're read once: tools that translate pages change `lang` later.
 */
const page = typeof document === 'undefined' ? undefined : document.documentElement
const language = page?.lang

defineCustomClientStrategy('custom-address', {
  getLocale: () => toLocale(language),
  // Another language is another address. `components/languages.tsx` links to it.
  setLocale: () => {},
})

let ofShop = toLocale(page?.dataset.shopLanguage) ?? baseLocale

/** The language of the addresses without one in front. One website is one shop, so it's the same for everybody. */
export const shopLanguage = () => ofShop

export function setShopLanguage(next: Locale) {
  ofShop = next
}

/** With this the browser tells server functions the language of its page. Their own address has none. */
export const languageHeader = 'x-language'

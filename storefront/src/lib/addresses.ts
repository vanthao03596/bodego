import { parseUrl } from '../../../src/lib/url'
import { getLocale, isLocale, locales } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'
import { shopLanguage } from './language'

/** The words in addresses. `src/routes` has them in Vietnamese. */
const vi = {
  paths: {
    'san-pham': 'san-pham',
    'danh-muc': 'danh-muc',
    'bo-suu-tap': 'bo-suu-tap',
    'tim-kiem': 'tim-kiem',
    'so-sanh': 'so-sanh',
    'dat-hang': 'dat-hang',
    'xem-truoc': 'xem-truoc',
    'don-hang': 'don-hang',
    'tra-cuu-don': 'tra-cuu-don',
    'chinh-sach': 'chinh-sach',
    trang: 'trang',
    'giao-hang': 'giao-hang',
    'doi-tra': 'doi-tra',
    'thanh-toan': 'thanh-toan',
    'bao-mat': 'bao-mat',
    'dieu-kien': 'dieu-kien',
  },
  /** What comes after the question mark. */
  params: { loc: 'loc', sap: 'sap', trang: 'trang', sp: 'sp', ma: 'ma', mau: 'mau' },
  sorts: {
    'ban-chay': 'ban-chay',
    moi: 'moi',
    'gia-tang': 'gia-tang',
    'gia-giam': 'gia-giam',
  },
}

/** A language that isn't here doesn't compile. Its words have only letters, digits and dashes. */
export const words: Record<Locale, typeof vi> = {
  vi,
  en: {
    paths: {
      'san-pham': 'products',
      'danh-muc': 'categories',
      'bo-suu-tap': 'collections',
      'tim-kiem': 'search',
      'so-sanh': 'compare',
      'dat-hang': 'checkout',
      'xem-truoc': 'preview',
      'don-hang': 'orders',
      'tra-cuu-don': 'track-order',
      'chinh-sach': 'policies',
      trang: 'pages',
      'giao-hang': 'delivery',
      'doi-tra': 'returns',
      'thanh-toan': 'payment',
      'bao-mat': 'privacy',
      'dieu-kien': 'terms',
    },
    params: {
      loc: 'filter',
      sap: 'sort',
      trang: 'page',
      sp: 'products',
      ma: 'number',
      mau: 'color',
    },
    sorts: {
      'ban-chay': 'popular',
      moi: 'newest',
      'gia-tang': 'price',
      'gia-giam': 'price-desc',
    },
  },
}

type Table = keyof typeof vi
type Translate = (table: Table, word: string) => string

/** What `src/routes` calls it. Knows the words of every language, so that old links keep working. */
function toRoute(table: Table, word: string) {
  for (const language of [getLocale(), ...locales]) {
    const found = Object.entries(words[language][table]).find(([, one]) => one === word)
    if (found) return found[0]
  }
  return word
}

const translateTo =
  (language: Locale): Translate =>
  (table, word) => {
    const own: Record<string, string> = words[language][table]
    return Object.hasOwn(own, word) ? own[word] : word
  }

/** Only the names that this website gave are changed: a product's name and what it holds stay. */
function rename(path: string, word: Translate) {
  const [, first, ...rest] = path.split('/')
  if (toRoute('paths', first) === 'chinh-sach' && rest[0]) rest[0] = word('paths', rest[0])
  return ['', word('paths', first), ...rest].join('/')
}

const renameSearch = (search: string, word: Translate) =>
  search.replaceAll(/([?&])([^=&]+)(=?)([^&]*)/g, (_, start, name, equals, value) => {
    const isSort = toRoute('params', name) === 'sap'
    return start + word('params', name) + equals + (isSort ? word('sorts', value) : value)
  })

/** `/en/products` is `en` and `/products`. Never `//`, which would lead to another website. */
function split(path: string): [Locale | undefined, string] {
  const [, first, ...rest] = path.split('/')
  return isLocale(first) ? [first, `/${rest.join('/').replace(/^\/+/, '')}`] : [undefined, path]
}

/** The language of the page at an address. */
export const languageOf = (path: string) => split(path)[0] ?? shopLanguage()

/**
 * The address of a page in a language: `/san-pham/ao-thun` is `/products/ao-thun` in the shop's
 * language and `/en/products/ao-thun` in another one.
 */
export function publicPath(path: string, language = getLocale()) {
  const shown = rename(path, translateTo(language))
  if (language === shopLanguage()) return shown
  return shown === '/' ? `/${language}` : `/${language}${shown}`
}

/** What comes after it: `?sap=gia-tang` is `?sort=price`. */
export const publicSearch = (search: string, language = getLocale()) =>
  renameSearch(search, translateTo(language))

/**
 * A link that staff wrote, "/san-pham" or with the website's whole address, leads to the page in the reader's
 * language. Nothing if it leads to another website, or to what isn't a page.
 */
export function ownPath(href: string, site: string) {
  // While developing, the website may not know its address.
  const own = parseUrl(site) ?? new URL('http://shop.invalid')
  const url = parseUrl(href, own)
  if (url?.origin !== own.origin) return undefined
  const [, first] = split(url.pathname)[1].split('/')
  if (first && !Object.hasOwn(vi.paths, toRoute('paths', first))) return undefined
  const { pathname, search, hash } = rewrite.output({ url: rewrite.input({ url }) })
  return pathname + search + hash
}

/**
 * Lets the router show `/products?sort=price` where the code says `/san-pham?sap=gia-tang`. A page
 * that is opened by the words of another language moves to the right address.
 */
export const rewrite = {
  input: ({ url }: { url: URL }) => {
    url.pathname = rename(split(url.pathname)[1], toRoute)
    url.search = renameSearch(url.search, toRoute)
    return url
  },
  output: ({ url }: { url: URL }) => {
    url.pathname = publicPath(url.pathname)
    url.search = publicSearch(url.search)
    return url
  },
}

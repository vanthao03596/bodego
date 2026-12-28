import { languages, m } from '../messages'

type Table = 'paths' | 'params' | 'sorts'

/** What `src/routes` calls it. Knows the words of every language, so that old links keep working. */
function toRoute(table: Table, word: string) {
  for (const texts of [m, ...Object.values(languages)]) {
    const found = Object.entries(texts[table]).find(([, one]) => one === word)
    if (found) return found[0]
  }
  return word
}

/** What the shop's language calls it. */
function toLocal(table: Table, word: string) {
  const words: Record<string, string> = m[table]
  return Object.hasOwn(words, word) ? words[word] : word
}

/** Only the names that this website gave are changed: a product's name and what it holds stay. */
function rename(path: string, word: typeof toRoute) {
  const [, first, ...rest] = path.split('/')
  if (toRoute('paths', first) === 'chinh-sach' && rest[0]) rest[0] = word('paths', rest[0])
  return ['', word('paths', first), ...rest].join('/')
}

const renameSearch = (search: string, word: typeof toRoute) =>
  search.replaceAll(/([?&])([^=&]+)(=?)([^&]*)/g, (_, start, name, equals, value) => {
    const isSort = toRoute('params', name) === 'sap'
    return start + word('params', name) + equals + (isSort ? word('sorts', value) : value)
  })

function change(url: URL, word: typeof toRoute) {
  url.pathname = rename(url.pathname, word)
  url.search = renameSearch(url.search, word)
  return url
}

/**
 * Lets the router show `/products?sort=price` where the code says `/san-pham?sap=gia-tang`. A page
 * that is opened by an address in another language moves to the right one.
 */
export const rewrite = {
  input: ({ url }: { url: URL }) => change(url, toRoute),
  output: ({ url }: { url: URL }) => change(url, toLocal),
}

/** The same for an address outside of the router: `/san-pham/ao-thun` is `/products/ao-thun`. */
export const publicPath = (path: string) => rename(path, toLocal)

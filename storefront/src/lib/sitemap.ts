import { locales } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'
import { publicPath } from './addresses'

/**
 * How many products a file has at most. Search engines take 50,000 addresses or 50 MB, and each product has one
 * address per language that names all the others.
 */
export const PER_FILE = 5_000

const xmlns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
const start = '<?xml version="1.0" encoding="UTF-8"?>'

/** Pages in every language, each with where to find the others. */
function urlSet(url: string, paths: Array<string>) {
  const at = (path: string, language: Locale) => url + encodeURI(publicPath(path, language))
  const urls = paths.flatMap((path) => {
    const links = locales
      .map((one) => `<xhtml:link rel="alternate" hreflang="${one}" href="${at(path, one)}"/>`)
      .join('')
    return locales.map((one) => `<url><loc>${at(path, one)}</loc>${links}</url>`)
  })
  return `${start}<urlset ${xmlns} xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`
}

/**
 * The sitemap of a shop with these pages and products. A large one is in several files, and what is at its address is
 * the list of them. Undefined if there is no such file.
 */
export function sitemap(url: string, pages: Array<string>, handles: Array<string>, file?: number) {
  const files = Math.ceil(handles.length / PER_FILE)
  if (file === undefined && files > 1) {
    const list = Array.from(
      { length: files },
      (_, index) => `<sitemap><loc>${url}/sitemap.xml?file=${index + 1}</loc></sitemap>`,
    )
    return `${start}<sitemapindex ${xmlns}>${list.join('')}</sitemapindex>`
  }
  const number = file ?? 1
  if (!Number.isInteger(number) || number < 1 || number > Math.max(files, 1)) return undefined
  const products = handles.slice((number - 1) * PER_FILE, number * PER_FILE)
  return urlSet(url, [
    ...(number === 1 ? pages : []),
    ...products.map((handle) => `/san-pham/${handle}`),
  ])
}

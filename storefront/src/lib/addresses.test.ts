import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, test } from 'vitest'

import { locales, overwriteGetLocale } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'
import { languageOf, publicPath, publicSearch, rewrite, words } from './addresses'
import { setShopLanguage } from './language'

/** A page in a language, of a shop that chose this language or another one. */
function open(page: Locale, shop = page) {
  overwriteGetLocale(() => page)
  setShopLanguage(shop)
}
afterEach(() => open('vi'))

const shown = (address: string) => write(rewrite.output({ url: read(address) }))
const route = (address: string) => write(rewrite.input({ url: read(address) }))
const read = (address: string) => new URL(address, 'http://shop.test')
const write = ({ pathname, search, hash }: URL) => pathname + search + hash

const pairs = [
  ['/', '/'],
  ['/san-pham', '/products'],
  ['/san-pham/ao-thun?v=3', '/products/ao-thun?v=3'],
  ['/san-pham/ao-thun?mau=mau', '/products/ao-thun?color=mau'],
  // The shop named these. They stay as they are, also when they look like a page.
  ['/san-pham/tim-kiem', '/products/tim-kiem'],
  [
    '/danh-muc/ao?loc=Size%3AM~sap%3Amoi&sap=gia-tang&trang=2',
    '/categories/ao?filter=Size%3AM~sap%3Amoi&sort=price&page=2',
  ],
  ['/tim-kiem?q=sap%3Dmoi', '/search?q=sap%3Dmoi'],
  ['/so-sanh?sp=ao-thun~ao-polo', '/compare?products=ao-thun~ao-polo'],
  ['/tra-cuu-don?ma=1142#top', '/track-order?number=1142#top'],
  ['/chinh-sach/doi-tra', '/policies/returns'],
  ['/trang/giao-hang', '/pages/giao-hang'],
  ['/images/1?size=thumb', '/images/1?size=thumb'],
]

test('a shop in English has its addresses in English', () => {
  open('en')
  for (const [inside, outside] of pairs) {
    expect(shown(inside)).toBe(outside)
    expect(route(outside)).toBe(inside)
  }
  expect(publicPath('/san-pham/ao-thun')).toBe('/products/ao-thun')
})

test('a shop in Vietnamese shows the addresses of its routes', () => {
  for (const [inside] of pairs) expect(shown(inside)).toBe(inside)
})

test('another language than the shop has chosen is in front of the address', () => {
  open('en', 'vi')
  for (const [inside, outside] of pairs) {
    const address = outside === '/' ? '/en' : `/en${outside}`
    expect(shown(inside)).toBe(address)
    expect(route(address)).toBe(inside)
  }
  expect(route('/en/')).toBe('/')
  open('vi', 'en')
  expect(shown('/san-pham')).toBe('/vi/san-pham')
})

test('the language of a page is in its address, or it is the one of the shop', () => {
  open('vi')
  expect(languageOf('/en')).toBe('en')
  expect(languageOf('/en/products')).toBe('en')
  expect(languageOf('/products')).toBe('vi')
  expect(languageOf('/english')).toBe('vi')
  open('en')
  expect(languageOf('/')).toBe('en')
  expect(languageOf('/vi/san-pham')).toBe('vi')
})

test('a page links to itself in every language', () => {
  open('en', 'vi')
  const [path, search] = ['/danh-muc/ao', '?sap=gia-tang&trang=2']
  expect(publicPath(path, 'vi') + publicSearch(search, 'vi')).toBe(path + search)
  expect(publicPath(path, 'en') + publicSearch(search, 'en')).toBe(
    '/en/categories/ao?sort=price&page=2',
  )
})

test('no address leads to another website', () => {
  for (const address of ['/en//evil.com', '/vi//evil.com/san-pham', '/en///evil.com']) {
    expect(route(address)).toMatch(/^\/[^/]/)
    expect(shown(route(address))).toMatch(/^\/[^/]/)
  }
})

test('an address in another language still leads to the page', () => {
  for (const [inside, outside] of pairs) {
    expect(route(outside)).toBe(inside)
    open('en')
    expect(route(inside)).toBe(inside)
    open('vi')
  }
})

test('every page has an address of its own in every language', () => {
  const files = ['index.tsx', '__root.tsx', 'images.$id.ts', 'robots[.]txt.ts', 'sitemap[.]xml.ts']
  const pages = readdirSync('src/routes')
    .filter((name) => !files.includes(name))
    .map((name) => name.split('.')[0])
  for (const { paths, params } of Object.values(words)) {
    expect(Object.keys(paths)).toEqual(expect.arrayContaining(pages))
    expect(Object.values(paths)).not.toEqual(expect.arrayContaining([expect.toBeOneOf(locales)]))
    expect(new Set(Object.values(paths)).size).toBe(Object.keys(paths).length)
    expect(new Set(Object.values(params)).size).toBe(Object.keys(params).length)
  }
})

test('the emails link to the same addresses', () => {
  const [vi, en] = ['vi', 'en'].map((language) =>
    JSON.parse(readFileSync(`../api/internal/text/messages/${language}.json`, 'utf8')),
  )
  open('en')
  for (const page of ['page_order', 'page_track_order']) expect(shown(vi[page])).toBe(en[page])
})

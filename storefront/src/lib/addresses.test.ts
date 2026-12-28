import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, test } from 'vitest'

import { languages, speak } from '../messages'
import { publicPath, rewrite } from './addresses'

afterEach(() => speak('vi'))

const shown = (address: string) => write(rewrite.output({ url: read(address) }))
const route = (address: string) => write(rewrite.input({ url: read(address) }))
const read = (address: string) => new URL(address, 'http://shop.test')
const write = ({ pathname, search, hash }: URL) => pathname + search + hash

const pairs = [
  ['/', '/'],
  ['/san-pham', '/products'],
  ['/san-pham/ao-thun?v=3', '/products/ao-thun?v=3'],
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
  ['/images/1?size=thumb', '/images/1?size=thumb'],
]

test('a shop in English has its addresses in English', () => {
  speak('en')
  for (const [inside, outside] of pairs) {
    expect(shown(inside)).toBe(outside)
    expect(route(outside)).toBe(inside)
  }
  expect(publicPath('/san-pham/ao-thun')).toBe('/products/ao-thun')
})

test('a shop in Vietnamese shows the addresses of its routes', () => {
  for (const [inside] of pairs) expect(shown(inside)).toBe(inside)
})

test('an address in another language still leads to the page', () => {
  for (const [inside, outside] of pairs) {
    expect(route(outside)).toBe(inside)
    speak('en')
    expect(route(inside)).toBe(inside)
    speak('vi')
  }
})

test('every page has an address of its own in every language', () => {
  const files = ['index.tsx', '__root.tsx', 'images.$id.ts', 'robots[.]txt.ts', 'sitemap[.]xml.ts']
  const pages = readdirSync('src/routes')
    .filter((name) => !files.includes(name))
    .map((name) => name.split('.')[0])
  for (const { paths, params } of Object.values(languages)) {
    expect(Object.keys(paths)).toEqual(expect.arrayContaining(pages))
    expect(new Set(Object.values(paths)).size).toBe(Object.keys(paths).length)
    expect(new Set(Object.values(params)).size).toBe(Object.keys(params).length)
  }
})

test('the emails link to the same addresses', () => {
  const texts = JSON.parse(readFileSync('../api/internal/text/en.json', 'utf8'))
  const links = Object.entries(texts).filter(([text]) => text.startsWith('/'))
  expect(links).toHaveLength(2)
  speak('en')
  for (const [inside, outside] of links) expect(shown(inside)).toBe(outside)
})

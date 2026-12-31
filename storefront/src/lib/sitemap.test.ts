import { expect, test } from 'vitest'

import { PER_FILE, sitemap } from './sitemap'

const url = 'https://shop.example.com'
const handles = (count: number) => Array.from({ length: count }, (_, index) => `ao-${index + 1}`)
const count = (xml: string | undefined, tag: string) => xml?.split(`<${tag}>`).length ?? 0

test('a small shop is in one file, in every language', () => {
  const xml = sitemap(url, ['/', '/san-pham'], handles(2))
  expect(xml).toContain(`<loc>${url}/san-pham/ao-2</loc>`)
  expect(xml).toContain(`<loc>${url}/en/products/ao-2</loc>`)
  expect(count(xml, 'loc') - 1).toBe(8)
  expect(sitemap(url, ['/'], [])).toContain(`<loc>${url}/</loc>`)
})

test('a large shop is in several, which have every product once', () => {
  const all = handles(PER_FILE * 2 + 1)
  const index = sitemap(url, ['/'], all)
  expect(index).toContain('<sitemapindex')
  expect(count(index, 'sitemap') - 1).toBe(3)
  expect(index).toContain(`<loc>${url}/sitemap.xml?file=3</loc>`)
  const files = [1, 2, 3].map((file) => sitemap(url, ['/'], all, file))
  expect(files.map((xml) => count(xml, 'url') - 1)).toEqual([PER_FILE * 2 + 2, PER_FILE * 2, 2])
  expect(files[2]).toContain(`/san-pham/ao-${all.length}<`)
})

test('there is no file after the last', () => {
  expect(sitemap(url, ['/'], handles(3), 2)).toBeUndefined()
  expect(sitemap(url, ['/'], handles(3), 0)).toBeUndefined()
  expect(sitemap(url, ['/'], handles(3), Number('x'))).toBeUndefined()
})

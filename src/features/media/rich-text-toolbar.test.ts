import { expect, it } from 'vitest'

import { toLink } from './rich-text-toolbar'

it.each([
  ['shop.vn/sale', 'https://shop.vn/sale'],
  [' http://shop.vn ', 'http://shop.vn/'],
  ['mailto:hi@shop.vn', 'mailto:hi@shop.vn'],
  ['javascript:alert(1)', undefined],
  ['/trang/chon-co', '/trang/chon-co'],
  ['//shop.vn', 'https://shop.vn/'],
  ['shop', undefined],
  ['', undefined],
])('reads %j as a link', (text, href) => {
  expect(toLink(text)).toBe(href)
})

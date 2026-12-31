import { expect, test } from 'vitest'

import { isOwnPage } from './start'

test('a proxy in front does the https, and other websites are still refused', () => {
  const request = new Request('http://shop.example.com/_serverFn/add')
  expect(isOwnPage('https://shop.example.com', request)).toBe(true)
  expect(isOwnPage('https://admin.shop.example.com', request)).toBe(false)
  expect(isOwnPage('https://shop.example.com:8443', request)).toBe(false)
  expect(isOwnPage('null', request)).toBe(false)
})

import { expect, test } from 'vitest'

import { howManyFit } from './fit'

test('needs no room for the way to the rest when there is no rest', () => {
  expect(howManyFit([100, 100, 100], 300, 80)).toBe(3)
})

test('makes room for the way to the rest', () => {
  expect(howManyFit([100, 100, 100], 299, 80)).toBe(2)
  expect(howManyFit([100, 100, 100], 279, 80)).toBe(1)
})

test('can be none', () => {
  expect(howManyFit([400, 100], 300, 80)).toBe(0)
  expect(howManyFit([], 0, 80)).toBe(0)
})

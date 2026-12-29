import { expect, it } from 'vitest'

import { untilFree } from './free-delivery'

// Free from 700.000đ, else 30.000đ. The goods cost 678.000đ.
const cart = {
  subtotal: 678_000,
  discountTotal: 0,
  shippingTotal: 30_000,
  lines: [{ discount: 0 }],
}

it('is what the goods lack, after their own discounts', () => {
  expect(untilFree(cart, 700_000)).toBe(22_000)
  expect(
    untilFree({ ...cart, discountTotal: 67_800, lines: [{ discount: 67_800 }] }, 700_000),
  ).toBe(89_800)
})

it('is nothing once delivery is free, also when a code made it so', () => {
  expect(untilFree({ ...cart, subtotal: 789_000, shippingTotal: 0 }, 700_000)).toBe(0)
  expect(untilFree({ ...cart, discountTotal: 30_000 }, 700_000)).toBe(0)
})

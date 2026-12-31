import { describe, expect, it } from 'vitest'

import { moneyOf } from './money'
import { choiceOf, keyOf, problemsOf, toItems, wishes } from './return-request'
import type { Choice } from './return-request'
import type { Returnable } from './shop'

const shirt: Returnable = {
  parcelId: 1,
  lineId: 2,
  title: 'Áo thun',
  variantTitle: 'M',
  imageId: null,
  quantity: 2,
  swaps: [
    { variantId: 5, title: 'M', same: true, soldOut: false, left: 9, difference: 0 },
    { variantId: 6, title: 'L', same: false, soldOut: false, left: null, difference: 20_000 },
    { variantId: 7, title: 'S', same: false, soldOut: false, left: 1, difference: -10_000 },
    { variantId: 8, title: 'XL', same: false, soldOut: true, left: 0, difference: 0 },
  ],
}
const belt: Returnable = { ...shirt, lineId: 3, title: 'Thắt lưng', variantTitle: '' }
const choice: Choice = {
  chosen: true,
  quantity: 2,
  reason: 'too_small',
  variantId: 6,
  note: ' Chật vai ',
}

const { formatMoney } = moneyOf({ locale: 'vi-VN', currency: 'VND', currencyDigits: 0 })

describe('a request to return something', () => {
  it('says what each swap costs', () => {
    expect(wishes(shirt, formatMoney).map(({ label }) => label)).toEqual([
      'Nhận lại tiền',
      'Đổi cái khác cùng loại M',
      'Đổi sang L (+20.000đ)',
      'Đổi sang S (-10.000đ)',
      'Đổi sang XL (hết hàng)',
    ])
    const plain = { ...belt, swaps: [{ ...shirt.swaps[0], title: '' }] }
    expect(wishes(plain, formatMoney).at(-1)?.label).toBe('Đổi cái khác cùng loại')
  })

  it('has only what was chosen', () => {
    expect(toItems([shirt, belt], {})).toBeUndefined()
    expect(toItems([shirt, belt], { [keyOf(shirt)]: choice })).toEqual([
      { parcelId: 1, lineId: 2, quantity: 2, reason: 'too_small', variantId: 6, note: 'Chật vai' },
    ])
  })

  it('needs a reason, and something that is still there', () => {
    // The only product is chosen from the start.
    expect(choiceOf({}, shirt, true).chosen).toBe(true)
    expect(toItems([shirt], {})).toBeUndefined()
    expect(problemsOf(choiceOf({}, shirt, true), shirt).reason).toBeDefined()

    const gone = { ...choice, variantId: 8 }
    expect(problemsOf(gone, shirt).variantId).toBeDefined()
    expect(toItems([shirt], { [keyOf(shirt)]: gone })).toBeUndefined()
    // Both of them come back, and there's one S.
    const few = { ...choice, variantId: 7 }
    expect(problemsOf(few, shirt).variantId).toContain('1 chiếc')
    expect(problemsOf({ ...few, quantity: 1 }, shirt).variantId).toBeUndefined()
    // One of the two was returned in the meantime.
    const items = toItems([{ ...shirt, quantity: 1 }], { [keyOf(shirt)]: choice })
    expect(items?.[0].quantity).toBe(1)
  })
})

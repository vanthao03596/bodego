import { describe, expect, it } from 'vitest'

import { blankDiscount, describeDiscount, discountFormSchema } from './model'
import type { DiscountForm } from './model'

const codes = (text: string) =>
  discountFormSchema.safeParse({ ...blankDiscount(), title: 'Tết', value: '10', codes: text })

it('reads one code per line', () => {
  expect(codes(' TET10 \r\n\nTET20\n').data?.codes).toEqual(['TET10', 'TET20'])
})

it('refuses a code with a space in it, instead of making two of it', () => {
  const [issue] = codes('OK\nTET 2027').error?.issues ?? []
  expect(issue.path).toEqual(['codes'])
  expect(issue.message).toContain('"TET 2027"')
})

describe('the most that a percentage takes off', () => {
  const saved = (form: Partial<DiscountForm>) =>
    discountFormSchema.safeParse({
      ...blankDiscount(),
      title: 'Tết',
      value: '20',
      codes: 'TET20',
      ...form,
    })

  it('is an amount, or no limit when empty', () => {
    expect(saved({ maxDiscount: '100.000' }).data?.maxDiscount).toBe(100_000)
    expect(saved({ maxDiscount: ' ' }).data?.maxDiscount).toBeNull()
  })

  it('is more than nothing', () => {
    expect(saved({ maxDiscount: '0' }).error?.issues[0].path).toEqual(['maxDiscount'])
  })

  it('is left out where it has no place, whatever was typed before', () => {
    for (const other of [{ valueType: 'fixed' }, { kind: 'free_shipping' }] as const) {
      const { data } = saved({ ...other, maxDiscount: '1.5' })
      expect(data).toMatchObject({ ...other, maxDiscount: null })
    }
  })

  it('is part of what the discount is called', () => {
    const fifth = { kind: 'amount_off_order', valueType: 'percentage', value: 2000 } as const
    expect(describeDiscount({ ...fifth, maxDiscount: null })).toBe('Giảm 20% cho đơn hàng')
    expect(describeDiscount({ ...fifth, maxDiscount: 100_000 })).toMatch(
      /^Giảm 20% cho đơn hàng, tối đa 100\.000\s₫$/,
    )
  })
})

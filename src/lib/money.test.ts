import { describe, expect, it } from 'vitest'

import {
  formatMoney,
  moneyText,
  optionalMoney,
  parseMoney,
  requiredMoney,
  tidyMoney,
} from './money'

describe('money', () => {
  it('reads amounts the way people type them', () => {
    for (const text of ['150000', '150,000', '150.000', ' 150 000 ', '150.000đ']) {
      expect(parseMoney(text)).toBe(150_000)
    }
    for (const text of ['', 'abc', '-5', '12k', '1.5', '199.99', '1,5', '0.500', '1.50.000'])
      expect(parseMoney(text)).toBeNaN()
  })

  it('shows what it reads', () => {
    expect(moneyText(1_234_567)).toBe('1.234.567')
    expect(parseMoney(moneyText(1_234_567))).toBe(1_234_567)
    expect(moneyText(null)).toBe('')
    expect(formatMoney(150_000)).toBe('150.000\u00a0₫')
  })

  it('tidies up what a spreadsheet copies', () => {
    for (const text of ['150000', '150,000', '150000.00', '150.000,0']) {
      expect(tidyMoney(text)).toBe('150.000')
    }
    expect(tidyMoney('free')).toBe('free')
    expect(tidyMoney('199.99')).toBe('199.99')
  })

  it('validates form fields', () => {
    expect(optionalMoney.parse('')).toBeNull()
    expect(requiredMoney.safeParse('').success).toBe(false)
    expect(optionalMoney.safeParse('x').success).toBe(false)
    expect(requiredMoney.parse('0')).toBe(0)
  })
})

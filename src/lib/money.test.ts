import { afterEach, describe, expect, it } from 'vitest'

import {
  formatMoney,
  moneyText,
  optionalMoney,
  parseMoney,
  requiredMoney,
  tidyMoney,
} from './money'
import { applyRegion, shopRegion } from './region'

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

describe('money with cents', () => {
  const vietnam = shopRegion().region
  afterEach(() => applyRegion(vietnam))
  const sellsIn = (country: string, currency: string, locale: string, currencyDigits = 2) =>
    applyRegion({ ...vietnam, country, currency, locale, currencyDigits })
  const plain = (text: string) => text.replaceAll(/\s/g, ' ')

  // The API writes them the same in emails: `api/internal/country/country_test.go`.
  it.each([
    ['SG', 'SGD', 'en-SG', '$1,234.50', '1,234.50'],
    ['DE', 'EUR', 'de-DE', '1.234,50 €', '1.234,50'],
    ['FR', 'EUR', 'fr-FR', '1 234,50 €', '1 234,50'],
    ['ES', 'EUR', 'es-ES', '1.234,50 €', '1.234,50'],
    ['CH', 'CHF', 'de-CH', "CHF 1'234.50", "1'234.50"],
  ])('writes and reads them as people in %s do', (country, currency, locale, shown, typed) => {
    sellsIn(country, currency, locale)
    expect(plain(formatMoney(123_450)).replace('’', "'")).toBe(shown)
    expect(plain(moneyText(123_450)).replace('’', "'")).toBe(typed)
    expect(parseMoney(moneyText(123_450))).toBe(123_450)
    expect(parseMoney(formatMoney(123_450))).toBe(123_450)
    // As other countries write them, too.
    for (const text of ['1234.5', '1234,50', '1,234.50', '1.234,50', `${currency} 1234.50`]) {
      expect(parseMoney(text)).toBe(123_450)
    }
    for (const text of ['1234', '1,234,000', '1.234.000']) {
      expect(parseMoney(text)).toBe(Number(text.replaceAll(/\D/g, '')) * 100)
    }
    for (const text of ['', 'free', '1.2.3', '1,23,456']) expect(parseMoney(text)).toBeNaN()
  })

  it('reads three digits after a separator as thousands, unless its country does not', () => {
    sellsIn('SG', 'SGD', 'en-SG')
    expect([parseMoney('1,234'), parseMoney('1.234')]).toEqual([123_400, NaN])
    sellsIn('DE', 'EUR', 'de-DE')
    expect([parseMoney('1.234'), parseMoney('1,234')]).toEqual([123_400, NaN])
    // These are no thousands anywhere.
    expect([parseMoney('0,125'), parseMoney('1234,567'), parseMoney('1,2345')]).toEqual([
      13, 123_457, 123,
    ])
  })

  it('has as many decimals as the API says', () => {
    sellsIn('JP', 'JPY', 'en-JP', 0)
    expect([formatMoney(1234), moneyText(1234), parseMoney('¥1,234')]).toEqual([
      '¥1,234',
      '1,234',
      1234,
    ])
  })
})

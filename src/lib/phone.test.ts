import { afterEach, expect, it } from 'vitest'

import { formatPhone, isPhone, loadPhoneNumbers, phoneExample } from './phone'
import { applyRegion, shopRegion } from './region'

const vietnam = shopRegion().region
afterEach(() => applyRegion(vietnam))

it('writes Vietnamese numbers without the library for the others', () => {
  expect(formatPhone('+84901234567')).toBe('0901234567')
  expect(formatPhone('0901234567')).toBe('0901234567')
  expect(formatPhone('+14155550100')).toBe('+14155550100')
  expect(isPhone('8123 4567', 'SG')).toBe(true)
  expect(isPhone('abc', 'SG')).toBe(false)
})

for (const [text, takes] of [
  ['0901 234 567', true],
  ['+84 901.234.567', true],
  ['024 3825 1234', true],
  ['+65 8123 4567', true],
  ['0901 23', false],
  ['0901 234 5678', false],
  ['+84 901 234 5678', false],
  ['abcxyz', false],
  ['901234567', false],
  ['0901 234 567 890', false],
] as const) {
  it(`${takes ? 'takes' : 'refuses'} ${text} in Vietnam`, () => {
    expect(isPhone(text, 'VN')).toBe(takes)
  })
}

it('writes the numbers of the shop’s country without the code, and others with it', async () => {
  await loadPhoneNumbers()
  expect(formatPhone('+84901234567')).toBe('0901234567')
  expect(formatPhone('+6581234567')).toBe('+65 8123 4567')
  applyRegion({ ...vietnam, country: 'US' })
  expect(formatPhone('+14155552671')).toBe('(415) 555-2671')
  expect(formatPhone('+84901234567')).toBe('+84 901 234 567')
  // Of an address in Singapore, and what someone may not see.
  expect(formatPhone('+6581234567', 'SG')).toBe('8123 4567')
  expect(formatPhone('+1 ••••2671')).toBe('+1 ••••2671')
  expect(phoneExample('SG')).toBe('8123 4567')
})

it('takes the same numbers as the API', async () => {
  await loadPhoneNumbers()
  for (const [text, country] of [
    ['8123 4567', 'SG'],
    ['+84 901 234 567', 'SG'],
    ['0084901234567', 'SG'],
    ['(415) 555-2671', 'US'],
    ['1 415 555 2671', 'US'],
    ['030/123456', 'DE'],
    ['07400 123456', 'GB'],
    ['06 1234 5678', 'IT'],
    ['06 30 123 4567', 'HU'],
    ['０９０-１２３４-５６７８', 'JP'],
  ]) {
    expect(isPhone(text, country), `${text} in ${country}`).toBe(true)
  }
  for (const [text, country] of [
    ['8123 456', 'SG'],
    ['8123 45678', 'SG'],
    ['0901 234 567', 'SG'],
    ['1-800-FLOWERS', 'US'],
    ['81+234567', 'SG'],
  ]) {
    expect(isPhone(text, country), `${text} in ${country}`).toBe(false)
  }
})

import { afterEach, expect, test } from 'vitest'

import countries from '../../../api/internal/address/countries.json'
import { baseLocale, locales, overwriteGetLocale } from '../paraglide/runtime'
import { addressFields, addressProblem, findState } from './address'
import { addressFormSchema } from './shop'

afterEach(() => overwriteGetLocale(() => baseLocale))

const fieldsIn = (country: keyof typeof countries) =>
  addressFields(addressFormSchema.parse({ country, rules: countries[country] }))

/** `!` for one that has to be filled in, `+` for two in one row. */
const summary = (country: keyof typeof countries) =>
  fieldsIn(country)
    .map(({ label, optional, narrow }) => `${label}${optional ? '' : '!'}${narrow ? '+' : ''}`)
    .join(', ')

test('the fields are in the order that people in the country write them', () => {
  expect(summary('SG')).toBe('Số nhà, tên đường!, Căn hộ, tầng, Mã bưu chính!')
  expect(summary('US')).toBe('Số nhà, tên đường!, Căn hộ, tầng, Thành phố!, Bang!+, Mã ZIP!+')
  expect(summary('DE')).toBe('Số nhà, tên đường!, Căn hộ, tầng, Mã bưu chính!+, Thành phố!+')
  expect(summary('JP')).toBe('Mã bưu chính!, Tỉnh!+, Thành phố!+, Số nhà, tên đường!, Căn hộ, tầng')
  expect(summary('HU')).toBe('Thành phố!, Số nhà, tên đường!, Căn hộ, tầng, Mã bưu chính!')
})

test.each(locales)('every country has a name for each of its fields in %s', (code) => {
  overwriteGetLocale(() => code)
  const unclear = (Object.keys(countries) as Array<keyof typeof countries>).filter((country) => {
    const names = fieldsIn(country).map(({ label }) => label)
    return !names.every(Boolean) || new Set(names).size < names.length
  })
  expect(unclear).toEqual([])
})

test('phones show numbers for a postal code without letters', () => {
  const digits = (country: keyof typeof countries) =>
    fieldsIn(country).find(({ name }) => name === 'postcode')?.digits
  expect(digits('US')).toBe(true)
  expect(digits('GB')).toBe(false)
  expect(digits('CA')).toBe(false)
})

test('a state is found by its code and by its name', () => {
  const states = fieldsIn('US').find(({ name }) => name === 'state')!.options
  for (const text of ['CA', 'ca', ' California ', 'California (CA)']) {
    expect(findState(states, text)?.value).toBe('CA')
  }
  expect(findState(states, 'Cal')).toBeUndefined()
  expect(findState(states, '')).toBeUndefined()
})

test('what is missing', () => {
  const problems = (country: keyof typeof countries, typed: Record<string, string>) => {
    const details = { address1: '', address2: '', ward: '', city: '', state: '', postcode: '' }
    return fieldsIn(country)
      .map((field) => addressProblem(field, { ...details, ...typed }))
      .filter(Boolean)
  }
  expect(problems('US', {})).toEqual([
    'Nhập số nhà và tên đường.',
    'Nhập thành phố.',
    'Chọn bang.',
    'Nhập mã ZIP.',
  ])
  const typed = { address1: '1 Market St', city: 'San Francisco', postcode: '94105' }
  expect(problems('US', { ...typed, state: 'Bavaria' })).toEqual(['Chọn bang có trong danh sách.'])
  expect(problems('US', { ...typed, state: 'CA' })).toEqual([])
  expect(problems('AE', { address1: '1 Sheikh Zayed Rd', state: 'Dubai' })).toEqual([])
})

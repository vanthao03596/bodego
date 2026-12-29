import { afterEach, expect, it } from 'vitest'

import countries from '../../../api/internal/address/countries.json'
import { applyRegion, shopRegion } from '../../lib/region'
import {
  countryOptions,
  findState,
  fullName,
  isPostcode,
  partLabel,
  placeName,
  placeParts,
  postalLines,
  requiredParts,
  shopPlaceLabel,
  splitName,
  suggestStates,
} from './address'
import { addressFormSchema, addressLines, isSameAddress, toAddressForm } from './model'

const vietnam = shopRegion().region
afterEach(() => applyRegion(vietnam))
const shopIn = (country: string) => applyRegion({ ...vietnam, country })

it('writes an address the way people in its country do', () => {
  const written = (country: string, address: Parameters<typeof postalLines>[1]) =>
    postalLines(country, address).join('|')
  expect(written('VN', { address1: '12 Trần Phú', ward: 'Phường Ba Đình', city: 'Hà Nội' })).toBe(
    '12 Trần Phú|Phường Ba Đình, Hà Nội',
  )
  expect(
    written('SG', { address1: '1 Raffles Place', address2: '#20-01', postcode: '048616' }),
  ).toBe('1 Raffles Place|#20-01|Singapore 048616')
  expect(written('SG', { address1: '1 Raffles Place' })).toBe('1 Raffles Place')
  const us = { address1: '1 Market St', city: 'San Francisco', state: 'CA', postcode: '94105' }
  expect(written('US', us)).toBe('1 Market St|San Francisco, CA 94105')
  expect(written('US', { ...us, city: '' })).toBe('1 Market St|CA 94105')
  expect(written('LU', { address1: '1 rue X', city: 'Luxembourg', postcode: '4750' })).toBe(
    '1 rue X|L-4750 Luxembourg',
  )
  const jp = { address1: '丸の内1-9-1', city: '千代田区', state: '東京都', postcode: '100-0005' }
  expect(written('JP', jp)).toBe('〒100-0005|東京都千代田区|丸の内1-9-1')
})

it('leaves the country out when it is the shop’s', () => {
  const address = {
    first_name: 'Mary Ann',
    last_name: 'Smith',
    address1: '1 Market St',
    city: 'San Francisco',
    state: 'CA',
    postcode: '94105',
    country: 'US',
  }
  const lines = ['Mary Ann Smith', '1 Market St', 'San Francisco, CA 94105']
  expect(addressLines(address)).toEqual([...lines, 'Mỹ'])
  shopIn('US')
  expect(addressLines(address)).toEqual(lines)
  // Written before addresses had to say where they are.
  expect(addressLines({ ...address, country: undefined })).toEqual(lines)
})

it('puts names in the order of the country', () => {
  expect(fullName({ first: 'An', last: 'Nguyễn Thị' })).toBe('Nguyễn Thị An')
  expect(splitName('Nguyễn Thị An')).toEqual({ first: 'An', last: 'Nguyễn Thị' })
  shopIn('US')
  expect(fullName({ first: 'Mary Ann', last: 'Smith' })).toBe('Mary Ann Smith')
  expect(splitName('Mary Ann Smith')).toEqual({ first: 'Mary Ann', last: 'Smith' })
  expect(splitName('Cher')).toEqual({ first: 'Cher', last: '' })
})

it('finds a state by its code and by its name, with or without accents', () => {
  for (const text of ['CA', ' ca ', 'california', 'California (CA)']) {
    expect(findState('US', text)?.value).toBe('CA')
  }
  expect(findState('US', 'Cal')).toBeUndefined()
  expect(findState('JP', 'tokyo')?.value).toBe('東京都')
  expect(findState('JP', '東京都')?.label).toBe('Tokyo (東京都)')
  expect(findState('BR', 'sao paulo')?.value).toBe('SP')
  expect(suggestStates('US', 'new').map(({ value }) => value)).toEqual(['NH', 'NJ', 'NM', 'NY'])
  expect(suggestStates('SG', '')).toEqual([])
})

it('knows what places the shop compares', () => {
  expect(shopPlaceLabel()).toBe('Tỉnh thành')
  expect(placeName('Hà Nội')).toBe('Hà Nội')
  shopIn('US')
  expect(shopPlaceLabel()).toBe('Bang')
  expect(placeName('CA')).toBe('California')
  shopIn('DE')
  expect(shopPlaceLabel()).toBe('Thành phố')
  shopIn('SG')
  expect(shopPlaceLabel()).toBeUndefined()
})

it('has a name for each part of an address, and takes the examples of the file', () => {
  const wrong = Object.entries(countries).filter(([country, rules]) => {
    const names = placeParts(country).map((part) => partLabel(country, part))
    const takesExample = !('postcode' in rules) || isPostcode(country, rules.postcode.example)
    return new Set(names).size < names.length || !takesExample || requiredParts(country).length < 2
  })
  expect(wrong).toEqual([])
  expect(isPostcode('GB', 'ec1y8sy')).toBe(true)
  expect(isPostcode('DE', 'D-10119')).toBe(true)
  expect(isPostcode('US', '9410')).toBe(false)
})

it('sends what is stored, not what is shown', () => {
  shopIn('US')
  const saved = { address1: '1 Market St', city: 'San Francisco', state: 'CA', country: 'US' }
  const form = toAddressForm(saved)
  expect(form.state).toBe('California (CA)')
  expect(addressFormSchema.parse(form)).toMatchObject(saved)
  expect(isSameAddress(form, { ...form, state: 'CA' })).toBe(true)
  expect(isSameAddress(form, { ...form, state: 'NY' })).toBe(false)
  const problems = (typed: Partial<typeof form>) =>
    addressFormSchema.safeParse({ ...form, ...typed }).error?.issues.map(({ message }) => message)
  expect(problems({ state: 'Bavaria', postcode: '9410' })).toEqual([
    'Chọn bang có trong danh sách.',
    'Nhập đúng dạng, ví dụ 95014.',
  ])
  expect(addressFormSchema.parse(toAddressForm(null)).country).toBe('')
})

it('offers every country, with the shop’s first', () => {
  shopIn('SG')
  const options = countryOptions()
  expect(options[0]).toEqual({ value: 'SG', label: 'Singapore' })
  expect(options.length).toBeGreaterThan(240)
  for (const country of Object.keys(countries)) {
    expect(country === '*' || options.some(({ value }) => value === country)).toBe(true)
  }
  expect(options.filter(({ value, label }) => value === label)).toEqual([])
})

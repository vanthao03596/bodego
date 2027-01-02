import { expect, test } from 'vitest'

import {
  askedSearch,
  listInput,
  listingSearch,
  readChoices,
  searchedColors,
  writeChoices,
} from './listing-search'

const at = (pathname: string, search: object = {}) => ({ pathname, search })
const shown = { loc: 'Size:M', trang: 2 }
const here = at('/san-pham', shown)

test('a filter counts as chosen while its products are on their way', () => {
  const going = { isLoading: true, location: at('/san-pham', { loc: 'Size:M~Size:L' }) }
  const asked = askedSearch({ ...going, resolvedLocation: here }, shown)
  expect(readChoices(asked.loc)).toEqual([
    { name: 'Size', value: 'M' },
    { name: 'Size', value: 'L' },
  ])
})

test('a filter that was taken off, or all of them, is off at once', () => {
  const going = { isLoading: true, location: at('/san-pham', { sap: 'moi' }) }
  expect(askedSearch({ ...going, resolvedLocation: here }, shown)).toEqual({ sap: 'moi' })
})

test('the list stays as it is shown when nothing loads, and on the way to another page', () => {
  const other = at('/danh-muc/ao', { loc: 'Size:L' })
  const cases = [
    { isLoading: false, location: here, resolvedLocation: here },
    { isLoading: true, location: other, resolvedLocation: here },
    // The first load, on the server and in the browser.
    { isLoading: true, location: here },
  ]
  for (const state of cases) expect(askedSearch(state, shown)).toBe(shown)
})

test('ignores what it cannot use in an address that is still loading', () => {
  const going = { isLoading: true, location: at('/san-pham', { loc: 5, sap: 'x', trang: 'y' }) }
  expect(askedSearch({ ...going, resolvedLocation: here }, shown)).toEqual({})
})

test('filters survive the trip through the address', () => {
  const choices = [
    { name: 'Size', value: 'M' },
    { name: 'Tỉ lệ', value: '1:2' },
    { name: 'Size: EU', value: '10~12kg' },
    { name: 'Vải', value: '100% cotton' },
  ]
  expect(readChoices(writeChoices(choices))).toEqual(choices)
  expect(writeChoices([])).toBeUndefined()
  expect(readChoices('~:~Size')).toEqual([])
  const search = listingSearch.parse({ loc: 'Size%3A EU:10%7E12kg', sap: 'nope', trang: 3 })
  expect(listInput(search)).toEqual({
    values: ['Size%3A EU:10~12kg'],
    sort: 'popular',
    pageSize: 72,
  })
  expect(listInput({}, 'áo')).toMatchObject({ q: 'áo', sort: 'best' })
  expect(listInput({ sap: 'ban-chay' }, 'áo')).toMatchObject({ sort: 'popular' })
})

test('a value is one choice in upper and lower case, as in old addresses', () => {
  expect(readChoices('Màu:Xám~Màu:xám~màu: XÁM ~Size:M')).toEqual([
    { name: 'Màu', value: 'Xám' },
    { name: 'Size', value: 'M' },
  ])
})

test('a search shows products in the colors it names', () => {
  const colors = [
    { name: 'Đen', label: 'Black' },
    { name: 'Xanh', label: 'Blue' },
    { name: 'Xanh đậm', label: 'Dark blue' },
  ]
  expect(searchedColors('ao thun ĐEN, size M', colors)).toEqual(['Đen'])
  expect(searchedColors('quần jean xanh đậm', colors)).toEqual(['Xanh đậm'])
  expect(searchedColors('quần jean xanh', colors)).toEqual(['Xanh'])
  expect(searchedColors('black shirt', colors)).toEqual(['Đen'])
  expect(searchedColors('denim', colors)).toEqual([])
})

import { expect, test } from 'vitest'

import { choiceText } from './facets'
import type { Facet } from './shop'

const facet = (name: string, spec: boolean, display: Facet['display'] = 'buttons'): Facet => ({
  name,
  label: name,
  spec,
  useful: true,
  display,
  values: [],
})

test('says what a chosen value is about', () => {
  const facets = [facet('Size', false), facet('Chất liệu', true), facet('Có lót', true, 'boolean')]
  expect(choiceText(facets, { name: 'Size', value: 'M' })).toBe('Size M')
  expect(choiceText(facets, { name: 'Chất liệu', value: 'Cotton' })).toBe('Chất liệu: Cotton')
  expect(choiceText(facets, { name: 'Có lót', value: 'yes' })).toBe('Có lót: Có')
})

test('says it in the language of the page, whose address has the names of the shop', () => {
  const color: Facet = {
    ...facet('Màu', false, 'color'),
    label: 'Color',
    values: [{ name: 'Đỏ', label: 'Red', hex: '#ff0000', hex2: null }],
  }
  expect(choiceText([color], { name: 'Màu', value: 'Đỏ' })).toBe('Color Red')
  expect(choiceText([color], { name: 'màu', value: 'đỏ' })).toBe('Color Red')
  // An old address can have one that no product has any more.
  expect(choiceText([color], { name: 'Màu', value: 'Tím' })).toBe('Color Tím')
})

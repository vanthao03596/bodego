import { describe, expect, it } from 'vitest'

import { blankVariant, toHandle } from './model'
import { addOption, addValue, removeOption, removeValue, renameValue } from './variants'
import type { OptionState } from './variants'

const start: OptionState = {
  options: [],
  variants: [{ ...blankVariant, id: 7, price: '100', sku: 'TEE' }],
}
const sizes = addOption(start, 'Size', ['M', 'L'])
const both = addOption(sizes, 'Color', ['Red', 'Blue'])
const names = (state: OptionState) => state.variants.map((v) => v.optionValues.join(' '))

describe('options and variants', () => {
  it('keeps the saved variant when an option is added', () => {
    expect(names(sizes)).toEqual(['M', 'L'])
    expect(sizes.variants.map(({ id, sku, price }) => [id, sku, price])).toEqual([
      [7, 'TEE', '100'],
      [0, '', '100'],
    ])
    expect(names(both)).toEqual(['M Red', 'M Blue', 'L Red', 'L Blue'])
  })

  it('adds a value in every combination', () => {
    expect(names(addValue(both, 0, 'S'))).toEqual([...names(both), 'S Red', 'S Blue'])
    expect(addValue(both, 0, 'M')).toBe(both)
  })

  it('renames a value without losing the variant', () => {
    const renamed = renameValue(both, 0, 'M', 'Medium')
    expect(renamed.options[0].values).toEqual(['Medium', 'L'])
    expect(renamed.variants[0]).toMatchObject({ id: 7, optionValues: ['Medium', 'Red'] })
    expect(renameValue(both, 0, 'M', 'L')).toBe(both)
  })

  it('removes a value, and the option with its last value', () => {
    const withoutL = removeValue(both, 0, 'L')
    expect(names(withoutL)).toEqual(['M Red', 'M Blue'])
    const withoutSize = removeValue(withoutL, 0, 'M')
    expect(withoutSize.options.map(({ name }) => name)).toEqual(['Color'])
    expect(names(withoutSize)).toEqual(['Red', 'Blue'])
  })

  it('merges variants when an option is removed', () => {
    expect(names(removeOption(both, 1))).toEqual(['M', 'L'])
    expect(removeOption(sizes, 0).variants).toEqual(start.variants)
  })
})

describe('toHandle', () => {
  it('drops accents and everything that does not belong in a URL', () => {
    expect(toHandle('  Áo thun Đen (Tết 2026)! ')).toBe('ao-thun-den-tet-2026')
  })
})

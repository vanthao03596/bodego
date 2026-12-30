import { describe, expect, it } from 'vitest'

import { blankVariant, toHandle } from './model'
import {
  addOption,
  addValue,
  changeOption,
  missingCombinations,
  removeOption,
  removeValue,
  removeVariants,
  renameValue,
  reorderOptions,
  reorderValues,
  restoreVariants,
} from './variants'
import type { OptionState } from './variants'

const start: OptionState = {
  options: [],
  variants: [{ ...blankVariant, id: 7, price: '100', sku: 'TEE' }],
  removed: [],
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

  it('shows a color as colors, and anything else as buttons', () => {
    const displays = ['Màu', ' màu sắc', 'Mầu mực', 'Size'].map(
      (name) => addOption(start, name, ['1']).options[0].display,
    )
    expect(displays).toEqual(['color', 'color', 'buttons', 'buttons'])
    const shown = changeOption(both, 0, { display: 'dropdown' })
    expect(shown.options.map(({ display }) => display)).toEqual(['dropdown', 'color'])
    expect(renameValue(shown, 0, 'M', 'Medium').options[0].display).toBe('dropdown')
  })

  it('adds a value in every combination', () => {
    expect(names(addValue(both, 0, 'S'))).toEqual([...names(both), 'S Red', 'S Blue'])
    expect(addValue(both, 0, 'M')).toBe(both)
  })

  it('gives a new size the images of its color, and a new color none', () => {
    const pictured = {
      ...both,
      variants: both.variants.map((v) => ({ ...v, imageIds: [v.optionValues[1], 'back'] })),
    }
    const imagesOf = (state: OptionState, value: string) =>
      state.variants.filter((v) => v.optionValues.includes(value)).map(({ imageIds }) => imageIds)
    expect(imagesOf(addValue(pictured, 0, 'S'), 'S')).toEqual([
      ['Red', 'back'],
      ['Blue', 'back'],
    ])
    expect(imagesOf(addValue(pictured, 1, 'Green'), 'Green')).toEqual([[], []])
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

describe('variants that were removed', () => {
  // As saved: every variant has its own ID.
  const saved = { ...both, variants: both.variants.map((v, index) => ({ ...v, id: index + 1 })) }
  const without = (state: OptionState, name: string) =>
    removeVariants(state, ({ optionValues }) => optionValues.join(' ') === name)

  it('come back as the same variants, in their place', () => {
    const less = without(without(saved, 'M Blue'), 'L Red')
    expect(names(less)).toEqual(['M Red', 'L Blue'])
    expect(missingCombinations(less)).toEqual([
      ['M', 'Blue'],
      ['L', 'Red'],
    ])
    const back = restoreVariants(less, [['M', 'Blue']])
    expect(back.variants.map(({ id }) => id)).toEqual([1, 2, 4])
    expect(restoreVariants(back, missingCombinations(back))).toEqual(saved)
  })

  it('come back with a value that is added again', () => {
    expect(addValue(removeValue(saved, 0, 'L'), 0, 'L')).toEqual(saved)
  })

  it('follow a value that gets another name', () => {
    const renamed = renameValue(without(saved, 'M Blue'), 1, 'Blue', 'Navy')
    expect(restoreVariants(renamed, [['M', 'Navy']]).variants.map(({ id }) => id)).toEqual([
      1, 2, 3, 4,
    ])
  })

  it('are new when there was none before, and like another in their group', () => {
    const gone = { ...without(saved, 'L Red'), removed: [] }
    const priced = {
      ...gone,
      variants: gone.variants.map((v) => ({ ...v, price: v.optionValues[0] === 'L' ? '9' : '1' })),
    }
    expect(restoreVariants(priced, [['L', 'Red']]).variants[2]).toMatchObject({
      id: 0,
      sku: '',
      price: '9',
    })
  })
})

describe('order', () => {
  it('of the values decides the order of the variants', () => {
    expect(names(reorderValues(both, 0, ['L', 'M']))).toEqual([
      'L Red',
      'L Blue',
      'M Red',
      'M Blue',
    ])
  })

  it('of the options changes the names of the variants too', () => {
    const swapped = reorderOptions(both, [1, 0])
    expect(swapped.options.map(({ name }) => name)).toEqual(['Color', 'Size'])
    expect(names(swapped)).toEqual(['Red M', 'Red L', 'Blue M', 'Blue L'])
    expect(swapped.variants[0].id).toBe(7)
  })
})

describe('toHandle', () => {
  it('drops accents and everything that does not belong in a URL', () => {
    expect(toHandle('  Áo thun Đen (Tết 2026)! ')).toBe('ao-thun-den-tet-2026')
  })
})

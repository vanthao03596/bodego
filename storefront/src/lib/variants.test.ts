import { expect, test } from 'vitest'

import type { Product } from './shop'
import { canChoose, choose, findVariant, firstChoices, photoOf } from './variants'

const swatch = (name: string) => ({ name, label: name, hex: null, hex2: null })
const variant = (id: number, optionValues: Array<string>, available: number | null) => ({
  id,
  optionValues,
  available,
  price: 100,
  compareAtPrice: null,
  imageId: `photo-${optionValues[0]}`,
})

const shirt: Pick<Product, 'options' | 'variants'> = {
  options: [
    { name: 'Màu', label: 'Color', display: 'color', values: [swatch('Đỏ'), swatch('Be')] },
    { name: 'Size', label: 'Size', display: 'buttons', values: [swatch('M'), swatch('L')] },
  ],
  variants: [
    variant(1, ['Đỏ', 'M'], 0),
    variant(2, ['Đỏ', 'L'], 0),
    variant(3, ['Be', 'M'], 2),
    variant(4, ['Be', 'L'], 0),
  ],
}

test('opens on a color that can be bought and leaves the size to the customer', () => {
  expect(firstChoices(shirt)).toEqual(['Be', undefined])
  expect(firstChoices(shirt, 3)).toEqual(['Be', 'M'])
  expect(firstChoices(shirt, 1)).toEqual(['Be', undefined])
})

test('a size that is sold out in the new color is no longer chosen', () => {
  const chosen = choose(shirt, ['Be', undefined], 1, 'M')
  expect(findVariant(shirt, chosen)?.id).toBe(3)
  expect(choose(shirt, chosen, 0, 'Đỏ')).toEqual(['Đỏ', undefined])
  expect(canChoose(shirt, ['Be'], 1, 'L')).toBe(false)
  expect(canChoose(shirt, ['Be', 'M'], 0, 'Đỏ')).toBe(false)
})

test('shows the photo of the color before a size is chosen', () => {
  expect(photoOf(shirt, ['Đỏ', undefined])).toBe('photo-Đỏ')
  expect(photoOf(shirt, [undefined, undefined])).toBeNull()
})

test('a product without options has one variant', () => {
  const bag = { options: [], variants: [variant(9, [], null)] }
  expect(findVariant(bag, firstChoices(bag))?.id).toBe(9)
})

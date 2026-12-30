import { expect, test } from 'vitest'

import type { Product } from './shop'
import {
  canBuy,
  canChoose,
  cardChoices,
  choose,
  describeLook,
  findVariant,
  firstChoices,
  hasSeveralPhotos,
  lacksPhotos,
  photoOf,
  photosOf,
} from './variants'

const swatch = (name: string) => ({ name, label: name, hex: null, hex2: null })
const variant = (id: number, optionValues: Array<string>, available: number) => ({
  id,
  optionValues,
  available,
  price: 100,
  compareAtPrice: null,
  imageIds: [`photo-${optionValues[0]}`],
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

test('opens on the color of the card that was tapped', () => {
  expect(firstChoices(shirt, undefined, 'Đỏ')).toEqual(['Đỏ', undefined])
  expect(firstChoices(shirt, undefined, 'Tím')).toEqual(['Be', undefined])
  // The size is not a color, whatever it is called.
  expect(firstChoices(shirt, undefined, 'M')).toEqual(['Be', undefined])
})

test('a card asks for the size that is left of its color', () => {
  const choices = cardChoices(shirt, 'Be')
  expect(choices).toEqual(['Be', undefined])
  expect(canBuy(shirt, choices)).toBe(true)
  expect(canBuy(shirt, ['Be', 'L'])).toBe(false)
  expect(canBuy(shirt, cardChoices(shirt, 'Đỏ'))).toBe(false)
  // Also when the shop has put the size first, and it doesn't ask what has one answer.
  const [color, size] = shirt.options
  const turned = {
    options: [size, { ...color, values: [swatch('Be')] }, { ...size, values: [swatch('Dài')] }],
    variants: [variant(5, ['M', 'Be', 'Dài'], 1), variant(6, ['L', 'Be', 'Dài'], 0)],
  }
  expect(cardChoices(turned, 'Be')).toEqual([undefined, 'Be', 'Dài'])
  expect(canBuy(turned, ['L', 'Be', 'Dài'])).toBe(false)
  expect(findVariant(turned, ['M', 'Be', 'Dài'])?.id).toBe(5)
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

test('shows the photos of the chosen color, and those that are of none', () => {
  const [red, , beige, large] = shirt.variants
  const pictured = (...lists: Array<Array<string>>) => ({
    options: shirt.options,
    images: ['red', 'sizes', 'beige', 'back', 'long'].map((id) => ({ id, alt: '' })),
    variants: [red, beige, large].map((one, index) => ({ ...one, imageIds: lists[index] })),
  })
  const ids = (product: ReturnType<typeof pictured>, ...choices: Array<string | undefined>) =>
    photosOf(product, choices).map(({ id }) => id)

  const all = pictured(['red'], ['back', 'beige'], ['long'])
  expect(ids(all, 'Đỏ', undefined)).toEqual(['red', 'sizes'])
  // Staff chose the order. A size with its own photo only puts that first.
  expect(ids(all, 'Be', undefined)).toEqual(['back', 'beige', 'long', 'sizes'])
  expect(ids(all, 'Be', 'L')).toEqual(['long', 'sizes', 'beige', 'back'])
  expect(ids(all, undefined, undefined)).toHaveLength(5)

  // Nothing to tell the colors apart by.
  expect(ids(pictured([], [], []), 'Be', undefined)).toHaveLength(5)
  expect(lacksPhotos(pictured([], [], []), ['Be', undefined])).toBe(false)
  // Another color is better than nothing, as long as the page says so.
  expect(ids(pictured(['red'], [], []), 'Be', undefined)).toHaveLength(5)
  expect(lacksPhotos(pictured(['red'], [], []), ['Be', undefined])).toBe(true)
  expect(lacksPhotos(pictured(['red'], [], []), ['Đỏ', undefined])).toBe(false)
})

test('one photo for each color is nothing to go through', () => {
  const images = ['photo-Đỏ', 'photo-Be'].map((id) => ({ id, alt: '' }))
  expect(hasSeveralPhotos({ ...shirt, images })).toBe(false)
  expect(hasSeveralPhotos({ ...shirt, images: [...images, { id: 'sizes', alt: '' }] })).toBe(true)
  expect(hasSeveralPhotos({ options: [], variants: [variant(9, [], 1)], images })).toBe(true)
})

test('a product without options has one variant', () => {
  const bag = { options: [], variants: [variant(9, [], 10)] }
  expect(findVariant(bag, firstChoices(bag))?.id).toBe(9)
})

test('photos stand in for colors, unless the product has both', () => {
  const [color, size] = shirt.options
  const pattern = { ...color, name: 'Họa tiết', label: 'Họa tiết', display: 'image' as const }
  const scarf = { ...shirt, options: [size, pattern] }
  expect(cardChoices(scarf, 'Be')).toEqual([undefined, 'Be'])
  const both = [pattern, { ...color, label: 'Màu' }]
  expect(cardChoices({ ...shirt, options: both }, 'Be')).toEqual([undefined, 'Be'])
  expect(describeLook({ options: [...both, size] }, ['Đỏ', 'Be', 'M'])).toBe('họa tiết Đỏ, màu Be')
})

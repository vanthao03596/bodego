import { expect, test } from 'vitest'

import { foresee } from './glimpse'

const color = (name: string, imageId: string | null, nextImageId: string | null = null) => ({
  name,
  label: name,
  hex: null,
  hex2: null,
  imageId,
  nextImageId,
  soldOut: false,
})
const shirt = { title: 'Shirt', imageId: 'a' }
const red = color('Đỏ', 'a')
const beige = color('Be', 'b')

test('A product without colors shows all of its photos, and keeps the place of the unknown ones', () => {
  expect(foresee({ ...shirt, photos: 3 })).toMatchObject({ ids: ['a', '', ''], several: true })
  expect(foresee({ ...shirt, nextImageId: 'b', photos: 2 }).ids).toEqual(['a', 'b'])
  expect(foresee({ ...shirt, photos: 1 })).toMatchObject({ ids: ['a'], several: false })
  expect(foresee({ title: '', imageId: null, photos: 0 })).toMatchObject({
    ids: [],
    several: false,
  })
})

test('What only the cart knows most likely has another photo', () => {
  expect(foresee(shirt)).toMatchObject({ ids: ['a', ''], several: true })
})

test('It shows the color that was asked for, or else the first that is left', () => {
  const colors = [{ ...red, soldOut: true }, beige]
  expect(foresee({ ...shirt, colors, photos: 2 }).color).toBe(beige)
  expect(foresee({ ...shirt, colors, photos: 2 }, 'Đỏ')).toMatchObject({
    color: colors[0],
    ids: ['a'],
    several: false,
  })
})

test('One color with two photos keeps the place for all, and so does a photo for every color', () => {
  const both = [color('Đỏ', 'a', 'a2'), beige]
  expect(foresee({ ...shirt, colors: both, photos: 3 })).toMatchObject({ ids: ['a', 'a2'] })
  expect(foresee({ ...shirt, colors: both, photos: 3 }, 'Be')).toMatchObject({
    ids: ['b'],
    several: true,
  })
  expect(foresee({ ...shirt, colors: [red, beige], photos: 3 })).toMatchObject({
    ids: ['a', ''],
    several: true,
  })
})

test('A color without photos has the ones of the others, unless none has any', () => {
  const colors = [red, color('Be', null)]
  expect(foresee({ ...shirt, colors, photos: 2 }, 'Be')).toMatchObject({
    lacking: true,
    ids: ['a', ''],
    several: true,
  })
  expect(foresee({ ...shirt, colors: [color('Be', null)], photos: 1 })).toMatchObject({
    lacking: false,
    ids: ['a'],
    several: false,
  })
})

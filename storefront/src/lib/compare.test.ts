import { expect, test } from 'vitest'

import { compare, readHandles } from './compare'
import type { Compared } from './compare'

const product = (
  options: Record<string, Array<string>>,
  specs: Record<string, Record<string, string>>,
): Compared => ({
  id: 1,
  handle: 'a',
  title: 'A',
  images: [],
  variants: [],
  categorySlug: null,
  options: Object.entries(options).map(([name, values]) => ({
    // Customers read the labels.
    name: `${name} of the shop`,
    label: name,
    display: 'buttons',
    values: values.map((value) => ({
      name: `${value} of the shop`,
      label: value,
      hex: null,
      hex2: null,
    })),
  })),
  specs: Object.entries(specs).map(([name, group]) => ({
    name,
    specs: Object.entries(group).map(([spec, value]) => ({
      name: spec,
      highlight: false,
      values: [value],
      number: null,
      unit: null,
      yes: null,
    })),
  })),
})

test('puts the same specs beside each other, whatever group they are in', () => {
  const shirt = product(
    { Size: ['S', 'M'] },
    { Dáng: { 'Chất liệu': 'Cotton', 'Kiểu cổ': 'Tròn' }, '': { 'Số túi': '1' } },
  )
  const trousers = product({}, { Vải: { 'chất liệu': 'Cotton', 'Kiểu cạp': 'Cao' } })
  expect(compare([shirt, trousers], 'vi-VN')).toEqual([
    { name: 'Có thể chọn', rows: [{ name: 'Size', texts: ['S, M', ''], same: false }] },
    {
      name: 'Dáng',
      rows: [
        { name: 'Chất liệu', texts: ['Cotton', 'Cotton'], same: true },
        { name: 'Kiểu cổ', texts: ['Tròn', ''], same: false },
      ],
    },
    { name: 'Thông tin khác', rows: [{ name: 'Số túi', texts: ['1', ''], same: false }] },
    { name: 'Vải', rows: [{ name: 'Kiểu cạp', texts: ['', 'Cao'], same: false }] },
  ])
})

test('reads up to three products from the address', () => {
  expect(readHandles('a~b-2~a~../x~~c~d')).toEqual(['a', 'b-2', 'c'])
  expect(readHandles()).toEqual([])
})

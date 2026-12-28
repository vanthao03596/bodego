import { expect, test } from 'vitest'

import type { Spec } from './shop'
import { firstSpecs, specText } from './specs'

const spec = (name: string, fields: Partial<Spec> = {}): Spec => ({
  name,
  highlight: false,
  values: [],
  number: null,
  unit: null,
  yes: null,
  ...fields,
})

test('what a spec says', () => {
  expect(specText(spec('Chất liệu', { values: ['Cotton', 'Linen'] }), 'vi-VN')).toBe(
    'Cotton, Linen',
  )
  expect(specText(spec('Trọng lượng', { number: 1200.5, unit: 'g' }), 'vi-VN')).toBe('1.200,5 g')
  expect(specText(spec('Trọng lượng', { number: 1200.5, unit: 'g' }), 'en-SG')).toBe('1,200.5 g')
  expect(specText(spec('Số túi', { number: 0 }), 'vi-VN')).toBe('0')
  expect(specText(spec('Có lót', { yes: false }), 'vi-VN')).toBe('Không')
})

test('a long table starts with what matters most', () => {
  const rows = Array.from({ length: 12 }, (_, index) => spec(`${index}`, { highlight: index > 9 }))
  const groups = [
    { name: 'A', specs: rows.slice(0, 6) },
    { name: '', specs: rows.slice(6) },
  ]
  expect([...firstSpecs(groups)!].map(({ name }) => name)).toEqual(['10', '11', '0', '1', '2', '3'])
  // Two more aren't worth a press.
  expect(firstSpecs([{ name: 'A', specs: rows.slice(0, 8) }])).toBeNull()
})

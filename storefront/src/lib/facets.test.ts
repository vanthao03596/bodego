import { expect, test } from 'vitest'

import { choiceText, usefulFacets } from './facets'

const facet = (name: string, spec: boolean, ...values: Array<string>) => ({
  name,
  spec,
  display: 'buttons',
  values: values.map((value) => ({ name: value, hex: null, hex2: null })),
})

test('only filters that narrow something down are shown', () => {
  const facets = [
    facet('Size', false, 'M', 'L'),
    facet('Màu', false, 'Be'),
    facet('Chất liệu', true, 'Cotton'),
    facet('Có lót', true, 'Có'),
  ]
  expect(usefulFacets(facets).map(({ name }) => name)).toEqual(['Size', 'Có lót'])
  expect(choiceText(facets, { name: 'Size', value: 'M' })).toBe('Size M')
  expect(choiceText(facets, { name: 'Chất liệu', value: 'Cotton' })).toBe('Chất liệu: Cotton')
})

import { expect, test } from 'vitest'

import { choiceText } from './facets'

const facet = (name: string, spec: boolean) => ({
  name,
  spec,
  useful: true,
  display: 'buttons',
  values: [],
})

test('says what a chosen value is about', () => {
  const facets = [facet('Size', false), facet('Chất liệu', true)]
  expect(choiceText(facets, { name: 'Size', value: 'M' })).toBe('Size M')
  expect(choiceText(facets, { name: 'Chất liệu', value: 'Cotton' })).toBe('Chất liệu: Cotton')
})

import { expect, test } from 'vitest'

import { choiceText } from './facets'
import type { Facet } from './shop'

const facet = (name: string, spec: boolean, display: Facet['display'] = 'buttons'): Facet => ({
  name,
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

import { expect, test } from 'vitest'

import { fitInside } from './shrink'

test('a photo keeps its shape and never grows', () => {
  expect(fitInside(4032, 3024)).toEqual({ width: 1600, height: 1200 })
  expect(fitInside(3024, 4032)).toEqual({ width: 1200, height: 1600 })
  expect(fitInside(300, 200)).toEqual({ width: 300, height: 200 })
  expect(fitInside(20_000, 3)).toEqual({ width: 1600, height: 1 })
})

import { expect, it } from 'vitest'

import { blankDiscount, discountFormSchema } from './model'

const codes = (text: string) =>
  discountFormSchema.safeParse({ ...blankDiscount(), title: 'Tết', value: '10', codes: text })

it('reads one code per line', () => {
  expect(codes(' TET10 \r\n\nTET20\n').data?.codes).toEqual(['TET10', 'TET20'])
})

it('refuses a code with a space in it, instead of making two of it', () => {
  const [issue] = codes('OK\nTET 2027').error?.issues ?? []
  expect(issue.path).toEqual(['codes'])
  expect(issue.message).toContain('"TET 2027"')
})

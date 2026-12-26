import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import { discountRowSchema, discountSchema, targetSchema } from './model'
import type { Discount, DiscountInput, DiscountRow } from './model'

export const discountsResource = createResource<
  Discount,
  DiscountInput,
  DiscountInput,
  DiscountRow
>({ key: 'discounts', path: '/discounts', schema: discountSchema, row: discountRowSchema })

export const endDiscount = (id: number) => discountsResource.action(id, 'end')

const targetsSchema = z.array(targetSchema)

export const targetSearch = (q: string) =>
  queryOptions({
    queryKey: ['discount-targets', q],
    queryFn: ({ signal }) => http.get('/discount-targets', targetsSchema, { query: { q }, signal }),
  })

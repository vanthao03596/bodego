import { createResource } from '../../lib/crud/resource'
import { priceListRowSchema, priceListSchema } from './model'
import type { PriceList, PriceListInput, PriceListRow } from './model'

export const priceListsResource = createResource<
  PriceList,
  PriceListInput,
  Partial<PriceListInput>,
  PriceListRow
>({ key: 'price-lists', path: '/price-lists', schema: priceListSchema, row: priceListRowSchema })

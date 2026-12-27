import { z } from 'zod'

import type { ListInput } from '../shop/products.functions'

/** How many products a list shows at first, and adds with each "Xem thêm". */
export const PAGE_SIZE = 24
const maxPages = 40

const sorts = {
  'ban-chay': 'popular',
  moi: 'newest',
  'gia-tang': 'price',
  'gia-giam': 'price-desc',
} as const
export type Sort = keyof typeof sorts
export const sortNames: Record<Sort, string> = {
  'ban-chay': 'Bán chạy',
  moi: 'Mới nhất',
  'gia-tang': 'Giá thấp đến cao',
  'gia-giam': 'Giá cao đến thấp',
}

/** What the address of a list says. Anything it can't use is ignored, so old links keep working. */
export const listingSearch = z.object({
  /** Chosen values, such as "Size:M~Màu:Be". */
  loc: z.string().optional().catch(undefined),
  sap: z
    .enum(Object.keys(sorts) as [Sort, ...Array<Sort>])
    .optional()
    .catch(undefined),
  trang: z.number().int().min(2).max(maxPages).optional().catch(undefined),
})
export type ListingSearch = z.infer<typeof listingSearch>

export interface Choice {
  name: string
  value: string
}

export const readChoices = (loc = ''): Array<Choice> =>
  loc
    .split('~')
    .map((one) => one.split(':'))
    .filter(([name, ...value]) => name && value.length > 0)
    .map(([name, ...value]) => ({ name, value: value.join(':') }))

export const writeChoices = (choices: Array<Choice>) =>
  choices.map(({ name, value }) => `${name}:${value}`).join('~') || undefined

export const listInput = ({ loc, sap, trang = 1 }: ListingSearch): ListInput => ({
  values: readChoices(loc).map(({ name, value }) => `${name}:${value}`),
  sort: sorts[sap ?? 'ban-chay'],
  pageSize: trang * PAGE_SIZE,
})

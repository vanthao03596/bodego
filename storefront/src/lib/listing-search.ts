import { z } from 'zod'

import type { ListInput } from '../shop/products.functions'

/** How many products a list shows at first, and adds with each press for more. */
export const PAGE_SIZE = 24
/** The API gives no more than 960 products at once. */
export const maxPages = 40

const sorts = {
  'ban-chay': 'popular',
  moi: 'newest',
  'gia-tang': 'price',
  'gia-giam': 'price-desc',
} as const
export type Sort = keyof typeof sorts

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

interface Place {
  pathname: string
  search: object
}

/** The part of the router's state that says where it is, and where it is going. */
interface RouterPlace {
  isLoading: boolean
  location: Place
  resolvedLocation?: Place
}

/**
 * What the customer asked of this list last. The address says so before its products are here, and
 * `shown` only after. On the way to another page, the list stays as it is shown.
 */
export const askedSearch = (
  { isLoading, location, resolvedLocation }: RouterPlace,
  shown: ListingSearch,
): ListingSearch =>
  isLoading && location.pathname === resolvedLocation?.pathname
    ? listingSearch.parse(location.search)
    : shown

export interface Choice {
  name: string
  value: string
}

// Names and values can have the signs that keep choices apart: an option "Size: EU", a size "10~12kg".
const codes: Record<string, string> = { '%': '%25', ':': '%3A', '~': '%7E' }
const encode = (text: string, signs: RegExp) => text.replaceAll(signs, (sign) => codes[sign])
const decode = (text: string) =>
  text.replaceAll(/%(?:25|3A|7E)/g, (code) => decodeURIComponent(code))

export const readChoices = (loc = ''): Array<Choice> =>
  loc
    .split('~')
    .map((one) => one.split(':'))
    .filter(([name, ...value]) => name && value.length > 0)
    .map(([name, ...value]) => ({ name: decode(name), value: decode(value.join(':')) }))

export const writeChoices = (choices: Array<Choice>) =>
  choices
    .map(({ name, value }) => `${encode(name, /[%:~]/g)}:${encode(value, /[%~]/g)}`)
    .join('~') || undefined

export const listInput = ({ loc, sap, trang = 1 }: ListingSearch): ListInput => ({
  values: readChoices(loc).map(({ name, value }) => `${encode(name, /[%:]/g)}:${value}`),
  sort: sorts[sap ?? 'ban-chay'],
  pageSize: trang * PAGE_SIZE,
})

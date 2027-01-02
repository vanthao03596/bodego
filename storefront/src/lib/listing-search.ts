import { z } from 'zod'

import type { ListInput } from '../shop/products.functions'
import { plain } from './places'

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

const plainWord = (text: string) => text.trim().normalize('NFC').toLowerCase()
/** Products can write a color or a size each in its way. "Xám" and "xám" are one, as in the API. */
export const sameWord = (a: string, b: string) => plainWord(a) === plainWord(b)
export const sameChoice = (a: Choice, b: Choice) =>
  sameWord(a.name, b.name) && sameWord(a.value, b.value)

/** An old address can have both "Xám" and "xám", which were two choices once. */
export const readChoices = (loc = ''): Array<Choice> =>
  loc
    .split('~')
    .map((one) => one.split(':'))
    .filter(([name, ...value]) => name && value.length > 0)
    .map(([name, ...value]) => ({ name: decode(name), value: decode(value.join(':')) }))
    .filter((one, index, all) => all.findIndex((other) => sameChoice(one, other)) === index)

export const writeChoices = (choices: Array<Choice>) =>
  choices
    .map(({ name, value }) => `${encode(name, /[%:~]/g)}:${encode(value, /[%~]/g)}`)
    .join('~') || undefined

const wordsOf = (text: string): Array<string> => plain(text).match(/[\p{L}\p{N}]+/gu) ?? []

/**
 * The colors that a search names, as "áo thun đen" does, in the shop's language or the customer's.
 * "Xanh navy" is that color only, and not "Xanh" too.
 */
export function searchedColors(q: string, colors: Array<{ name: string; label: string }>) {
  const asked = wordsOf(q)
  const found = (text: string) => {
    const words = wordsOf(text)
    return words.every((word) => asked.includes(word)) ? words.length : 0
  }
  const fits = colors.map(({ name, label }) => Math.max(found(name), found(label)))
  const best = Math.max(1, ...fits)
  return colors.filter((_, index) => fits[index] === best).map(({ name }) => name)
}

/** A search begins with what fits it best, and other lists with what sells most. */
export const listInput = ({ loc, sap, trang = 1 }: ListingSearch, q?: string): ListInput => ({
  q,
  values: readChoices(loc).map(({ name, value }) => `${encode(name, /[%:]/g)}:${value}`),
  sort: sap ? sorts[sap] : q ? 'best' : 'popular',
  pageSize: trang * PAGE_SIZE,
})

import { m } from '../paraglide/messages'
import type { Product } from './shop'
import { specText } from './specs'

/** More than this doesn't fit beside each other on a phone. */
export const MOST = 3

/** What the page to compare needs of a product. */
export type Compared = Pick<
  Product,
  'id' | 'handle' | 'title' | 'images' | 'options' | 'variants' | 'specs' | 'categorySlug'
>

/** "ao-thun~ao-polo" in the address, so that it can be shared. */
export const readHandles = (text = '') =>
  [...new Set(text.split('~').filter((one) => /^[a-z0-9-]+$/.test(one)))].slice(0, MOST)
export const writeHandles = (handles: ReadonlyArray<string>) => handles.join('~') || undefined

interface Row {
  name: string
  /** One for each product. Empty when it isn't known. */
  texts: Array<string>
  /** Whether they all say the same. */
  same: boolean
}
interface Group {
  name: string
  rows: Array<Row>
}

/**
 * What there is to choose and all specs, side by side. A spec is found by its name: products of
 * other categories may have it in another group, or not at all.
 */
export function compare(
  products: ReadonlyArray<Pick<Compared, 'options' | 'specs'>>,
  locale: string,
): Array<Group> {
  const options = m.compare_options()
  const groups = new Map<string, Map<string, Array<string>>>()
  const placeOf = new Map<string, Array<string>>()
  const add = (group: string, name: string, product: number, text: string) => {
    const key = `${group === options} ${name.toLowerCase()}`
    let texts = placeOf.get(key)
    if (!texts) {
      texts = products.map(() => '')
      placeOf.set(key, texts)
      const rows = groups.get(group) ?? new Map<string, Array<string>>()
      groups.set(group, rows.set(name, texts))
    }
    texts[product] = text
  }
  for (const [index, product] of products.entries()) {
    for (const { label, values } of product.options)
      add(options, label, index, values.map((value) => value.label).join(', '))
    for (const group of product.specs)
      for (const spec of group.specs)
        add(group.name || m.other_specs(), spec.name, index, specText(spec, locale))
  }
  return [...groups].map(([name, rows]) => ({
    name,
    rows: [...rows].map(([row, texts]) => ({
      name: row,
      texts,
      same: texts.every((text) => text === texts[0]),
    })),
  }))
}

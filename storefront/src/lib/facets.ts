import { m } from '../paraglide/messages'
import type { Choice } from './listing-search'
import type { Facet } from './shop'

/** The address has `yes` in every language, so that a list keeps its filters in another one. */
export function valueText(facet: Facet | undefined, value: string) {
  if (facet?.display !== 'boolean') return value
  return value === 'yes' ? m.yes() : m.no()
}

/** "Size M", but "Kiểu cổ: Cổ tròn". */
export function choiceText(facets: ReadonlyArray<Facet>, { name, value }: Choice) {
  const facet = facets.find((one) => one.name === name)
  return `${name}${facet?.spec ? ':' : ''} ${valueText(facet, value)}`
}

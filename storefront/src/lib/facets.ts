import { m } from '../paraglide/messages'
import { sameWord } from './listing-search'
import type { Choice } from './listing-search'
import type { Facet } from './shop'

/**
 * What customers read for a value in the address, which has the name that it has in every language:
 * a list keeps its filters in another one.
 */
export function valueText(facet: Facet | undefined, value: string) {
  if (facet?.display === 'boolean') return value === 'yes' ? m.yes() : m.no()
  return facet?.values.find(({ name }) => sameWord(name, value))?.label ?? value
}

/** "Size M", but "Kiểu cổ: Cổ tròn". */
export function choiceText(facets: ReadonlyArray<Facet>, { name, value }: Choice) {
  const facet = facets.find((one) => sameWord(one.name, name))
  return `${facet?.label ?? name}${facet?.spec ? ':' : ''} ${valueText(facet, value)}`
}

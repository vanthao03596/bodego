import type { Choice } from './listing-search'
import type { Facet } from './shop'

/** One value narrows nothing down, unless it is a yes: the other products don't have it. */
export const usefulFacets = (facets: ReadonlyArray<Facet>) =>
  facets.filter(({ spec, values }) => values.length > 1 || (spec && values[0]?.name === 'Có'))

/** "Size M", but "Kiểu cổ: Cổ tròn". */
export function choiceText(facets: ReadonlyArray<Facet>, { name, value }: Choice) {
  const spec = facets.some((facet) => facet.spec && facet.name === name)
  return `${name}${spec ? ':' : ''} ${value}`
}

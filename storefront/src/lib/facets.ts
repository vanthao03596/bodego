import type { Choice } from './listing-search'
import type { Facet } from './shop'

/** "Size M", but "Kiểu cổ: Cổ tròn". */
export function choiceText(facets: ReadonlyArray<Facet>, { name, value }: Choice) {
  const spec = facets.some((facet) => facet.spec && facet.name === name)
  return `${name}${spec ? ':' : ''} ${value}`
}

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'

import { RecordField } from '../../../../components/form-fields'
import { SearchInput } from '../../../../components/search-input'
import { allLocationsQuery } from '../../../../features/inventory/api'
import { CategoryFilter } from './category-filter'
import { m } from '../../../../lib/text'

interface StockSearch {
  q?: string
  locationId?: number
}

/** Which items at which location. For any route whose search has `StockSearch`. */
export function StockFilters() {
  const { q = '', locationId }: StockSearch = useSearch({ strict: false })
  const { data: locations } = useQuery(allLocationsQuery)
  const navigate = useNavigate()
  const choose = (change: StockSearch, replace = false) =>
    void navigate({
      to: '.',
      search: (prev) => ({ ...prev, ...change, page: undefined }),
      replace,
      resetScroll: false,
    })
  return (
    <>
      <SearchInput
        placeholder={m.product_or_sku()}
        value={q}
        className="w-56 [&>*>[data-slot=field-label]]:sr-only"
        // Typing replaces the history entry instead of adding one per keystroke.
        onSearch={(next) => choose({ q: next }, true)}
      />
      {locations && (locations.items.length > 1 || locationId !== undefined) && (
        <RecordField
          label={m.location()}
          emptyLabel={m.reports_all_locations()}
          options={locations.items}
          value={locationId}
          onValueChange={(id) => choose({ locationId: id ?? undefined })}
        />
      )}
      <CategoryFilter />
    </>
  )
}

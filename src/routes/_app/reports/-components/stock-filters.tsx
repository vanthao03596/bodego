import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'

import { RecordField } from '../../../../components/form-fields'
import { SearchInput } from '../../../../components/search-input'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { allLocationsQuery } from '../../../../features/inventory/api'

interface StockSearch {
  q?: string
  locationId?: number
  categoryId?: number
}

/** Which items at which location. For any route whose search has `StockSearch`. */
export function StockFilters() {
  const { q = '', locationId, categoryId }: StockSearch = useSearch({ strict: false })
  const { data: locations } = useQuery(allLocationsQuery)
  const { data: categories } = useQuery(allCategoriesQuery)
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
        label="Tìm kiếm"
        placeholder="Sản phẩm hoặc SKU"
        value={q}
        className="w-56 [&>*>[data-slot=field-label]]:sr-only"
        // Typing replaces the history entry instead of adding one per keystroke.
        onSearch={(next) => choose({ q: next }, true)}
      />
      {locations && (locations.items.length > 1 || locationId !== undefined) && (
        <RecordField
          label="Địa điểm"
          emptyLabel="Mọi địa điểm"
          options={locations.items}
          value={locationId}
          onValueChange={(id) => choose({ locationId: id ?? undefined })}
        />
      )}
      {categories && (categories.items.length > 0 || categoryId !== undefined) && (
        <RecordField
          label="Danh mục"
          emptyLabel="Mọi danh mục"
          options={categories.items}
          value={categoryId}
          onValueChange={(id) => choose({ categoryId: id ?? undefined })}
        />
      )}
    </>
  )
}

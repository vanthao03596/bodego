import { useQuery } from '@tanstack/react-query'
import { useSearch } from '@tanstack/react-router'

import { RecordFilter } from '../../../../components/list'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { m } from '../../../../lib/text'

/** For any route whose search has `categoryId`. */
export function CategoryFilter() {
  const { categoryId }: { categoryId?: number } = useSearch({ strict: false })
  const { data: categories } = useQuery(allCategoriesQuery)
  if (!categories || (categories.items.length === 0 && categoryId === undefined)) return null
  return (
    <RecordFilter
      label={m.category()}
      emptyLabel={m.reports_all_categories()}
      param="categoryId"
      options={categories.items}
      value={categoryId}
    />
  )
}

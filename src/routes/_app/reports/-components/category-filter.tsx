import { useQuery } from '@tanstack/react-query'
import { useSearch } from '@tanstack/react-router'

import { RecordFilter } from '../../../../components/list'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { t } from '../../../../lib/text'

/** For any route whose search has `categoryId`. */
export function CategoryFilter() {
  const { categoryId }: { categoryId?: number } = useSearch({ strict: false })
  const { data: categories } = useQuery(allCategoriesQuery)
  if (!categories || (categories.items.length === 0 && categoryId === undefined)) return null
  return (
    <RecordFilter
      label={t('Danh mục // one')}
      emptyLabel={t('Mọi danh mục')}
      param="categoryId"
      options={categories.items}
      value={categoryId}
    />
  )
}

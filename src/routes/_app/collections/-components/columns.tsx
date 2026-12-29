import { RowLink } from '../../../../components/links'
import { formatCount } from '../../../../lib/format'
import type { CollectionRow, CollectionSortKey } from '../../../../features/collections/model'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<CollectionRow, CollectionSortKey>> = [
  {
    id: 'title',
    header: m.collection(),
    sortKey: 'title',
    value: ({ title }) => title,
    cell: (collection) => (
      <RowLink to="/collections/$collectionId" params={{ collectionId: collection.id }}>
        {collection.title}
      </RowLink>
    ),
  },
  {
    id: 'kind',
    phone: 'plain',
    header: m.collections_how_products_are_chosen(),
    className: 'text-muted-foreground',
    value: ({ conditionCount }) =>
      conditionCount > 0 ? m.collections_by_conditions() : m.collections_by_hand(),
    cell: (collection) =>
      collection.conditionCount > 0 ? m.collections_by_conditions() : m.collections_by_hand(),
  },
  {
    id: 'productCount',
    header: m.products(),
    sortKey: 'productCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ productCount }) => productCount,
    cell: (collection) => formatCount(collection.productCount),
  },
]

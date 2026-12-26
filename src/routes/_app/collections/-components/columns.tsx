import { RowLink } from '../../../../components/links'
import { formatCount } from '../../../../lib/format'
import type { CollectionRow, CollectionSortKey } from '../../../../features/collections/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<CollectionRow, CollectionSortKey>> = [
  {
    id: 'title',
    header: 'Bộ sưu tập',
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
    header: 'Cách chọn sản phẩm',
    className: 'text-muted-foreground',
    value: ({ conditionCount }) => (conditionCount > 0 ? 'Theo điều kiện' : 'Chọn thủ công'),
    cell: (collection) => (collection.conditionCount > 0 ? 'Theo điều kiện' : 'Chọn thủ công'),
  },
  {
    id: 'productCount',
    header: 'Sản phẩm',
    sortKey: 'productCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ productCount }) => productCount,
    cell: (collection) => formatCount(collection.productCount),
  },
]

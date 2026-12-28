import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { priceListSortKeys } from '../../../features/price-lists/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { priceListsResource } from '../../../features/price-lists/api'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: priceListSortKeys,
  defaultSort: 'name',
  filters: {},
})

export const Route = createFileRoute('/_app/price-lists')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(t('Bảng giá')) }] }),
  component: PriceListsLayout,
})

function PriceListsLayout() {
  const canEdit = useCan('discounts.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Bảng giá')}
        description={t('Giá khác cho một số khách hoặc kênh bán hàng, ví dụ giá sỉ.')}
        actions={
          canEdit && (
            <ButtonLink to="/price-lists/new" variant="primary">
              <PlusIcon />
              {t('Thêm bảng giá')}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="price-lists"
        columns={columns}
        file={{ name: t('bang-gia'), rows: priceListsResource.api.export }}
        placeholder={t('Tên')}
      />
      <Outlet />
    </div>
  )
}

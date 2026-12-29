import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'

import { AddLink } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { priceListSortKeys } from '../../../features/price-lists/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { priceListsResource } from '../../../features/price-lists/api'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: priceListSortKeys,
  defaultSort: 'name',
  filters: {},
})

export const Route = createFileRoute('/_app/price-lists')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(m.price_lists()) }] }),
  component: PriceListsLayout,
})

function PriceListsLayout() {
  const canEdit = useCan('discounts.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.price_lists()}
        description={m.price_lists_other_prices_for_some_customers()}
        actions={
          canEdit && <AddLink to="/price-lists/new">{m.price_lists_add_price_list()}</AddLink>
        }
      />
      <ListToolbar
        list="price-lists"
        columns={columns}
        file={{ name: m.filename_price_lists(), rows: priceListsResource.api.export }}
        placeholder={m.name()}
      />
      <Outlet />
    </div>
  )
}

import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { priceListSortKeys } from '../../../features/price-lists/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

const search = createListSearch({
  sortKeys: priceListSortKeys,
  defaultSort: 'name',
  filters: {},
})

export const Route = createFileRoute('/_app/price-lists')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle('Price lists') }] }),
  component: PriceListsLayout,
})

function PriceListsLayout() {
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Price lists"
        description="Other prices for some customers or sales channels, such as wholesale."
        actions={
          canEdit && (
            <ButtonLink to="/price-lists/new" variant="primary">
              <PlusIcon />
              New price list
            </ButtonLink>
          )
        }
      />
      <ListToolbar placeholder="Name" />
      <Outlet />
    </div>
  )
}

import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'

import { AddLink } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { collectionSortKeys } from '../../../features/collections/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { collectionsResource } from '../../../features/collections/api'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: collectionSortKeys,
  defaultSort: 'title',
  filters: {},
})

export const Route = createFileRoute('/_app/collections')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults })] },
  head: () => ({ meta: [{ title: pageTitle(m.collections()) }] }),
  component: CollectionsLayout,
})

function CollectionsLayout() {
  const canEdit = useCan('products.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.collections()}
        actions={
          canEdit && <AddLink to="/collections/new">{m.collections_add_collection()}</AddLink>
        }
      />
      <ListToolbar
        list="collections"
        columns={columns}
        file={{ name: m.filename_collections(), rows: collectionsResource.api.export }}
        placeholder={m.name()}
      />
      <Outlet />
    </div>
  )
}

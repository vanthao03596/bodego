import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { collectionSortKeys } from '../../../features/collections/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

const search = createListSearch({
  sortKeys: collectionSortKeys,
  defaultSort: 'title',
  filters: {},
})

export const Route = createFileRoute('/_app/collections')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults })] },
  head: () => ({ meta: [{ title: pageTitle('Collections') }] }),
  component: CollectionsLayout,
})

function CollectionsLayout() {
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Collections"
        actions={
          canEdit && (
            <ButtonLink to="/collections/new" variant="primary">
              <PlusIcon />
              New collection
            </ButtonLink>
          )
        }
      />
      <ListToolbar placeholder="Title" />
      <Outlet />
    </div>
  )
}

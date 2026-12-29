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
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: collectionSortKeys,
  defaultSort: 'title',
  filters: {},
})

export const Route = createFileRoute('/_app/collections')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults })] },
  head: () => ({ meta: [{ title: pageTitle(t('Bộ sưu tập')) }] }),
  component: CollectionsLayout,
})

function CollectionsLayout() {
  const canEdit = useCan('products.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Bộ sưu tập')}
        actions={canEdit && <AddLink to="/collections/new">{t('Thêm bộ sưu tập')}</AddLink>}
      />
      <ListToolbar
        list="collections"
        columns={columns}
        file={{ name: t('bo-suu-tap'), rows: collectionsResource.api.export }}
        placeholder={t('Tên')}
      />
      <Outlet />
    </div>
  )
}

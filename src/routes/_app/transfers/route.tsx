import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  transferSortKeys,
  transferStatusLabels,
  transferStatuses,
} from '../../../features/transfers/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { transfersResource } from '../../../features/transfers/api'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: transferSortKeys,
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: { status: z.enum(transferStatuses).optional().catch(undefined) },
})

export const Route = createFileRoute('/_app/transfers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(t('Chuyển kho')) }] }),
  component: TransfersLayout,
})

function TransfersLayout() {
  const { status } = Route.useSearch()
  const canEdit = useCan('inventory.transfer')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Chuyển kho')}
        description={t('Hàng đang về từ nhà cung cấp hoặc chuyển giữa các địa điểm.')}
        actions={
          canEdit && (
            <ButtonLink to="/transfers/new" variant="primary">
              <PlusIcon />
              {t('Tạo phiếu chuyển')}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="transfers"
        columns={columns}
        file={{ name: t('chuyen-kho'), rows: transfersResource.api.export }}
        placeholder={t('Mã tham chiếu, địa điểm hoặc nhà cung cấp')}
        filters={[status]}
      >
        <FilterChips
          label={t('Trạng thái')}
          param="status"
          options={transferStatuses}
          labels={transferStatusLabels}
          value={status}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}

import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink, SegmentLink, SegmentedControl } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { draftKindLabels, draftKinds, draftSortKeys } from '../../../features/orders/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { draftsResource } from '../../../features/orders/api'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: draftSortKeys,
  defaultSort: 'updatedAt',
  defaultDir: 'desc',
  filters: { kind: z.enum(draftKinds).default('draft').catch('draft') },
})

export const Route = createFileRoute('/_app/drafts')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, kind: 'draft' })] },
  head: () => ({ meta: [{ title: pageTitle(t('Đơn nháp và giỏ hàng')) }] }),
  component: DraftsLayout,
})

function DraftsLayout() {
  const { kind } = Route.useSearch()
  const canEdit = useCan('orders.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Đơn nháp và giỏ hàng')}
        description={
          kind === 'draft'
            ? t('Đơn nhân viên đã tạo dở và có thể hoàn tất.')
            : t('Khách còn hàng trong giỏ và cách liên hệ.')
        }
        actions={
          canEdit && (
            <ButtonLink to="/orders/new" variant="primary">
              <PlusIcon />
              {t('Tạo đơn hàng')}
            </ButtonLink>
          )
        }
      />
      <SegmentedControl label={t('Nội dung hiển thị')}>
        {draftKinds.map((value) => (
          <SegmentLink
            key={value}
            from={Route.fullPath}
            search={(prev) => ({ ...prev, kind: value, page: 1 })}
            activeOptions={{ exact: true }}
            resetScroll={false}
          >
            {draftKindLabels[value]}
          </SegmentLink>
        ))}
      </SegmentedControl>
      <ListToolbar
        list="drafts"
        columns={columns}
        file={{ name: t('don-nhap'), rows: draftsResource.api.export }}
        placeholder={t('Tên, email hoặc số điện thoại')}
        view={{ kind }}
      />
      <Outlet />
    </div>
  )
}

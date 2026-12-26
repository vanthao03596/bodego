import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { allGroupsQuery } from '../../../features/customers/api'
import { priceListsResource } from '../../../features/price-lists/api'
import { blankPriceList } from '../../../features/price-lists/model'
import { PriceListForm } from '../../../features/price-lists/price-list-form'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/price-lists_/new')({
  loader: async ({ context }) => {
    await Promise.all([
      loadQuery(context.queryClient, allChannelsQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle('Thêm bảng giá', 'Bảng giá') }] }),
  pendingComponent: RecordPending,
  component: NewPriceListPage,
})

function NewPriceListPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(priceListsResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/price-lists" variant="ghost" size="sm" className="-ml-2.5">
            Tất cả bảng giá
          </ButtonLink>
        }
        title="Thêm bảng giá"
      />
      <PriceListForm
        values={blankPriceList}
        submitLabel={saving ? 'Đang tạo' : 'Tạo bảng giá'}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(`Đã tạo ${saved.name}.`)
              await navigate({
                to: '/price-lists/$priceListId',
                params: { priceListId: saved.id },
                replace: true,
                ignoreBlocker: true,
              })
            },
          })
        }
      />
    </div>
  )
}

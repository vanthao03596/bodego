import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { collectionsResource } from '../../../features/collections/api'
import type { CollectionForm as Values } from '../../../features/collections/model'
import { CollectionForm } from './-components/collection-form'
import { loadQuery } from '../../../lib/route-loading'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/collections_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allCategoriesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thêm bộ sưu tập'), t('Bộ sưu tập')) }] }),
  pendingComponent: RecordPending,
  component: NewCollectionPage,
})

const blank: Values = {
  title: '',
  handle: '',
  matchType: 'all',
  conditions: [],
  included: [],
  excluded: [],
  products: [],
}

function NewCollectionPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(collectionsResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/collections" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả bộ sưu tập')}
          </ButtonLink>
        }
        title={t('Thêm bộ sưu tập')}
      />
      <CollectionForm
        values={blank}
        submitLabel={t('Tạo bộ sưu tập')}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(t('Đã tạo {name}.', { name: saved.title }))
              await navigate({
                to: '/collections/$collectionId',
                params: { collectionId: saved.id },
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

import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { SimpleList } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allSpecsQuery, specTypeLabels, specsResource } from '../../features/specs/api'
import { SpecDialog } from '../../features/specs/spec-dialog'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/specs')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allSpecsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thông số')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: SpecsPage,
})

function SpecsPage() {
  const { data } = useSuspenseQuery(allSpecsQuery)
  return (
    <SimpleList
      needs={{ edit: 'products.edit', remove: 'products.delete' }}
      title={t('Thông số')}
      description={t(
        'Khách đọc để biết về sản phẩm, như chất liệu hay xuất xứ. Mẫu của mỗi danh mục lấy từ đây.',
      )}
      noun={t('thông số // noun')}
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: t('Tên'),
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'type',
          header: t('Cách nhập'),
          cell: ({ type, unit, values }) => (
            <>
              <span>{unit ? `${specTypeLabels[type]} (${unit})` : specTypeLabels[type]}</span>
              {values.length > 0 && (
                <span className="line-clamp-2 text-muted-foreground">
                  {values.map(({ name }) => name).join(', ')}
                </span>
              )}
            </>
          ),
        },
        {
          id: 'filter',
          header: t('Khách lọc'),
          cell: ({ filter }) => (filter ? t('Có') : t('Không')),
        },
        {
          id: 'productCount',
          header: t('Sản phẩm'),
          cell: ({ productCount }) => formatCount(productCount),
        },
      ]}
      remove={specsResource.mutations.remove}
      deleteDescription={t(
        'Thông số cũng biến mất khỏi mẫu của các danh mục. Không xóa được khi còn sản phẩm đang dùng.',
      )}
      form={(spec, onClose) => <SpecDialog spec={spec} onClose={onClose} />}
    />
  )
}

import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { SimpleList } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allColorsQuery, colorsResource } from '../../features/colors/api'
import { ColorDialog } from '../../features/colors/color-dialog'
import { Swatch } from '../../features/colors/swatch'
import { loadQuery } from '../../lib/route-loading'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/colors')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allColorsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Bảng màu')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: ColorsPage,
})

function ColorsPage() {
  const { data } = useSuspenseQuery(allColorsQuery)
  return (
    <SimpleList
      needs={{ edit: 'products.edit', remove: 'products.delete' }}
      title={t('Bảng màu')}
      description={t(
        'Màu dùng chung cho mọi sản phẩm: phân loại hiện bằng ô màu tự nhận màu theo tên giá trị.',
      )}
      noun={t('màu // noun')}
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: t('Tên'),
          cell: (color) => (
            <span className="flex items-center gap-2.5 font-medium">
              <Swatch color={color} className="size-5" />
              {color.name}
            </span>
          ),
        },
        {
          id: 'hex',
          header: t('Mã màu'),
          cell: ({ hex, hex2 }) => (
            <span className="text-muted-foreground">{[hex, hex2].filter(Boolean).join(' / ')}</span>
          ),
        },
      ]}
      remove={colorsResource.mutations.remove}
      deleteDescription={t('Giá trị phân loại có tên này sẽ hiện bằng chữ.')}
      form={(color, onClose) => <ColorDialog color={color} onClose={onClose} />}
    />
  )
}

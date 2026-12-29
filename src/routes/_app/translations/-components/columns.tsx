import { RowLink } from '../../../../components/links'
import type { ListColumn } from '../../../../components/list'
import { Badge } from '../../../../components/ui'
import { Thumbnail } from '../../../../features/products/thumbnail'
import {
  translationStateLabels,
  translationStateTones,
} from '../../../../features/translations/api'
import type { TranslatedProduct } from '../../../../features/translations/api'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<TranslatedProduct, 'title'>> = [
  {
    id: 'title',
    header: t('Sản phẩm // one'),
    value: ({ title }) => title,
    cell: (product) => (
      <span className="flex items-center gap-3">
        <Thumbnail imageId={product.imageId} compact />
        <RowLink
          to="/translations/$productId"
          params={{ productId: product.id }}
          search={({ language }) => ({ language })}
        >
          {product.title}
        </RowLink>
      </span>
    ),
  },
  {
    id: 'translatedTitle',
    header: t('Tên đã dịch'),
    value: ({ translatedTitle }) => translatedTitle,
    cell: ({ translatedTitle }) => translatedTitle,
  },
  {
    id: 'state',
    phone: 'plain',
    header: t('Trạng thái'),
    value: ({ state }) => translationStateLabels[state],
    cell: ({ state }) => (
      <Badge tone={translationStateTones[state]}>{translationStateLabels[state]}</Badge>
    ),
  },
]

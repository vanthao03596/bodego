import { RowLink } from '../../../../components/links'
import type { ListColumn } from '../../../../components/list'
import { Badge } from '../../../../components/ui'
import { Thumbnail } from '../../../../features/products/thumbnail'
import {
  pageOf,
  translationStateLabels,
  translationStateTones,
} from '../../../../features/translations/api'
import type {
  TranslatedArticle,
  TranslatedProduct,
  TranslationState,
} from '../../../../features/translations/api'
import { m } from '../../../../lib/text'

const stateColumn = {
  id: 'state',
  phone: 'plain',
  header: m.status(),
  value: ({ state }: { state: TranslationState }) => translationStateLabels[state],
  cell: ({ state }: { state: TranslationState }) => (
    <Badge tone={translationStateTones[state]}>{translationStateLabels[state]}</Badge>
  ),
} as const

export const columns: Array<ListColumn<TranslatedProduct, 'title'>> = [
  {
    id: 'title',
    header: m.product(),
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
    header: m.translated_name(),
    value: ({ translatedTitle }) => translatedTitle,
    cell: ({ translatedTitle }) => translatedTitle,
  },
  stateColumn,
]

export const articleColumns: Array<ListColumn<TranslatedArticle, 'title'>> = [
  {
    id: 'title',
    header: m.website_page_name(),
    value: pageOf,
    cell: (article) => (
      <RowLink
        to="/translations/articles/$articleId"
        params={{ articleId: article.id }}
        search={({ language }) => ({ language })}
      >
        {pageOf(article)}
      </RowLink>
    ),
  },
  {
    id: 'start',
    header: m.website_block_article(),
    value: ({ title }) => title,
    cell: ({ title }) => <span className="line-clamp-2 break-words">{title || m.image()}</span>,
  },
  stateColumn,
]

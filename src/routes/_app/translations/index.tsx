import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import {
  translateInto,
  translatedProductsQuery,
  wordsQuery,
} from '../../../features/translations/api'
import { loadQuery } from '../../../lib/route-loading'
import { t } from '../../../lib/text'
import { columns } from './-components/columns'
import { WordForm } from './-components/word-form'

export const Route = createFileRoute('/_app/translations/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps: { kind, language, todo, q, page, pageSize } }) => {
    const query = { language: translateInto(language), todo: todo === 'yes', q, page, pageSize }
    return kind === 'product'
      ? { products: translatedProductsQuery(query) }
      : { words: wordsQuery({ ...query, kind }) }
  },
  loader: async ({ context }) => {
    await (context.products
      ? loadQuery(context.queryClient, context.products)
      : loadQuery(context.queryClient, context.words))
  },
  pendingComponent: () => <ListSkeleton />,
  component: Translations,
})

function Translations() {
  const { products, words } = Route.useRouteContext()
  return products ? <Products query={products} /> : <Words query={words} />
}

function Products({ query }: { query: ReturnType<typeof translatedProductsQuery> }) {
  const { data } = useSuspenseQuery(query)
  const { sort, dir, kind, language } = Route.useSearch()
  return (
    <ListResults
      list="translations"
      data={data}
      caption={t('Bản dịch')}
      noun={t('sản phẩm // noun')}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
      view={{ kind, language }}
    />
  )
}

function Words({ query }: { query: ReturnType<typeof wordsQuery> }) {
  const { data } = useSuspenseQuery(query)
  const { kind, language, q, todo, page } = Route.useSearch()
  // Other words are another form.
  return (
    <WordForm
      key={[kind, language, q, todo, page].join(' ')}
      kind={kind}
      language={translateInto(language)}
      data={data}
    />
  )
}

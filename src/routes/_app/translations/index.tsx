import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import {
  translateInto,
  translatedArticlesQuery,
  translatedProductsQuery,
  wordsQuery,
} from '../../../features/translations/api'
import { loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'
import { articleColumns, columns } from './-components/columns'
import { WordForm } from './-components/word-form'

export const Route = createFileRoute('/_app/translations/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps: { kind, language, todo, q, page, pageSize } }) => {
    const query = { language: translateInto(language), todo: todo === 'yes', q, page, pageSize }
    if (kind === 'product') return { products: translatedProductsQuery(query) }
    if (kind === 'article') return { articles: translatedArticlesQuery(query) }
    return { words: wordsQuery({ ...query, kind }) }
  },
  loader: async ({ context }) => {
    const { queryClient, products, articles, words } = context
    if (products) await loadQuery(queryClient, products)
    else if (articles) await loadQuery(queryClient, articles)
    else await loadQuery(queryClient, words)
  },
  pendingComponent: () => <ListSkeleton />,
  component: Translations,
})

function Translations() {
  const { products, articles, words } = Route.useRouteContext()
  if (products) return <Products query={products} />
  return articles ? <Articles query={articles} /> : <Words query={words} />
}

function Products({ query }: { query: ReturnType<typeof translatedProductsQuery> }) {
  const { data } = useSuspenseQuery(query)
  const { sort, dir, kind, language } = Route.useSearch()
  return (
    <ListResults
      list="translations"
      data={data}
      caption={m.translations()}
      noun={m.noun_product}
      columns={columns}
      sort={{ sort, dir }}
      view={{ kind, language }}
    />
  )
}

function Articles({ query }: { query: ReturnType<typeof translatedArticlesQuery> }) {
  const { data } = useSuspenseQuery(query)
  const { sort, dir, kind, language } = Route.useSearch()
  return (
    <ListResults
      list="translations"
      data={data}
      caption={m.translations()}
      noun={m.noun_article}
      columns={articleColumns}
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

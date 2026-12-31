import { hashKey, mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { z } from 'zod'

import { ApiError } from '../../lib/api/errors'
import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { isOutdated } from '../../lib/crud/seen'
import { shopRegion } from '../../lib/region'
import { languages, m } from '../../lib/text'
import type { Language } from '../../lib/text'

/** What the website can be in besides the shop's own language. */
export const otherLanguages = () =>
  languages.filter((language) => language !== shopRegion().region.language)

/** The one to translate into: from the address, or else the first. */
export const translateInto = (asked: Language | undefined) =>
  otherLanguages().find((language) => language === asked) ?? otherLanguages()[0]

export const wordKinds = ['category', 'collection', 'option', 'spec', 'delivery', 'banner'] as const
export type WordKind = (typeof wordKinds)[number]
export const translationKinds = ['product', ...wordKinds, 'article'] as const
export type TranslationKind = (typeof translationKinds)[number]
export const translationKindLabels: Record<TranslationKind, string> = {
  product: m.products(),
  category: m.categories(),
  collection: m.collections(),
  option: m.options(),
  spec: m.specs(),
  delivery: m.ways_to_ship(),
  banner: m.translations_page_texts(),
  article: m.website_block_article(),
}

const wordSchema = z.object({
  id: z.string(),
  kind: z.enum(wordKinds),
  /** In the shop's language. Products share it. */
  name: z.string(),
  /** What it is a value of, such as Size. Empty for a name. */
  of: z.string(),
  /** Empty: customers read the name. */
  text: z.string(),
  /** It looks the same in every language, such as XL. */
  same: z.boolean(),
  /** What every shop calls it, for a common one without a translation. */
  suggested: z.string(),
})
export type Word = z.infer<typeof wordSchema>
type WordInput = Pick<Word, 'kind' | 'name' | 'text'>

export const translationStates = ['missing', 'outdated', 'done'] as const
export type TranslationState = (typeof translationStates)[number]
export const translationStateLabels: Record<TranslationState, string> = {
  missing: m.translations_not_finished(),
  outdated: m.translations_original_changed(),
  done: m.translations_translated(),
}
export const translationStateTones = { missing: 'gray', outdated: 'amber', done: 'green' } as const

const rowSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  imageId: z.string().nullable(),
  translatedTitle: z.string(),
  state: z.enum(translationStates),
})
export type TranslatedProduct = z.infer<typeof rowSchema>

const productSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  description: z.string(),
  translatedTitle: z.string(),
  translatedDescription: z.string(),
  /** The original has changed since. */
  titleOutdated: z.boolean(),
  descriptionOutdated: z.boolean(),
  words: z.array(wordSchema),
})
export type ProductTranslation = z.infer<typeof productSchema>

const articleRowSchema = z.object({
  id: z.number().int(),
  /** Empty: it's on the home page. */
  pageTitle: z.string(),
  /** Its first words. */
  title: z.string(),
  state: z.enum(translationStates),
})
export type TranslatedArticle = z.infer<typeof articleRowSchema>
/** What the page of an article is called. */
export const pageOf = ({ pageTitle }: Pick<TranslatedArticle, 'pageTitle'>) =>
  pageTitle || m.website_home()

const articleSchema = z.object({
  id: z.number().int(),
  /** Null: the home page. */
  pageId: z.number().int().nullable(),
  pageTitle: z.string(),
  title: z.string(),
  html: z.string(),
  translatedHtml: z.string(),
  /** The original has changed since. */
  htmlOutdated: z.boolean(),
})
export type ArticleTranslation = z.infer<typeof articleSchema>

/** How much is left to translate, of each kind. */
export const translationCountsQuery = (language: Language) =>
  queryOptions({
    queryKey: ['translations', 'counts', language],
    queryFn: async ({ signal }) => {
      const schema = z.array(z.object({ kind: z.enum(translationKinds), count: z.number().int() }))
      const counts = await http.get('/translations', schema, { query: { language }, signal })
      return Object.fromEntries(counts.map(({ kind, count }) => [kind, count])) as Record<
        TranslationKind,
        number
      >
    },
  })

interface ListQuery {
  language: Language
  q: string
  /** Only what isn't done. */
  todo: boolean
  page: number
  pageSize: number
}

export const translatedProductsQuery = (query: ListQuery) =>
  queryOptions({
    queryKey: ['translations', 'products', query],
    queryFn: ({ signal }) =>
      http.get('/translations/products', pageSchema(rowSchema), { query: { ...query }, signal }),
  })

export const translatedArticlesQuery = (query: ListQuery) =>
  queryOptions({
    queryKey: ['translations', 'articles', query],
    queryFn: ({ signal }) =>
      http.get('/translations/articles', pageSchema(articleRowSchema), {
        query: { ...query },
        signal,
      }),
  })

export const wordsQuery = (query: ListQuery & { kind: WordKind }) =>
  queryOptions({
    queryKey: ['translations', 'words', query],
    queryFn: ({ signal }) =>
      http.get('/translations/words', pageSchema(wordSchema), { query: { ...query }, signal }),
  })

async function readOne<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal) {
  try {
    return await http.get(path, schema, { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw notFound()
    throw error
  }
}

const productPath = (id: number, language: Language) => `/products/${id}/translations/${language}`
export const productTranslationQuery = (id: number, language: Language) =>
  queryOptions({
    queryKey: ['translations', 'product', id, language],
    queryFn: ({ signal }) => readOne(productPath(id, language), productSchema, signal),
  })

const articlePath = (id: number, language: Language) =>
  `/website-articles/${id}/translations/${language}`
export const articleTranslationQuery = (id: number, language: Language) =>
  queryOptions({
    queryKey: ['translations', 'article', id, language],
    queryFn: ({ signal }) => readOne(articlePath(id, language), articleSchema, signal),
  })

/** Everything but `except` is out of date: other products have the same words. */
const invalidate = (client: QueryClient, except?: QueryKey) =>
  client.invalidateQueries({
    predicate: ({ queryHash }) => !except || queryHash !== hashKey(except),
  })

export const saveWords = (language: Language) =>
  mutationOptions({
    mutationFn: (words: Array<WordInput>) =>
      http.put('/translations/words', z.undefined(), { body: { language, words } }),
    onSuccess: (_data, _words, _onMutateResult, { client }) => invalidate(client),
  })

/** Saves one record, and shows at once what the API made of it. */
const saveOne = <T, TInput>(
  path: string,
  schema: z.ZodType<T>,
  { queryKey }: { queryKey: QueryKey },
) =>
  mutationOptions({
    mutationFn: (body: TInput) => http.patch(path, schema, { body }),
    onSuccess: async (saved, _body, _onMutateResult, { client }) => {
      await client.cancelQueries({ queryKey, exact: true })
      client.setQueryData(queryKey, saved)
      await invalidate(client, queryKey)
    },
    onError: (error, _body, _onMutateResult, { client }) =>
      isOutdated(error) ? invalidate(client) : undefined,
  })

interface ProductTranslationInput {
  translatedTitle?: string
  translatedDescription?: string
  words?: Array<WordInput>
  seen?: Record<string, unknown>
}
export const saveProductTranslation = (id: number, language: Language) =>
  saveOne<ProductTranslation, ProductTranslationInput>(
    productPath(id, language),
    productSchema,
    productTranslationQuery(id, language),
  )

interface ArticleTranslationInput {
  translatedHtml?: string
  seen?: Record<string, unknown>
}
export const saveArticleTranslation = (id: number, language: Language) =>
  saveOne<ArticleTranslation, ArticleTranslationInput>(
    articlePath(id, language),
    articleSchema,
    articleTranslationQuery(id, language),
  )

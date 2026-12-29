import { hashKey, mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { z } from 'zod'

import { ApiError } from '../../lib/api/errors'
import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { isOutdated } from '../../lib/crud/seen'
import { lowerFirst } from '../../lib/format'
import { shopRegion } from '../../lib/region'
import { language as own, languages, t } from '../../lib/text'
import type { Language } from '../../lib/text'
import { languageLabels } from '../regional/api'

/** What the website can be in besides the shop's own language. */
export const otherLanguages = () =>
  languages.filter((language) => language !== shopRegion().region.language)

/** The one to translate into: from the address, or else the first. */
export const translateInto = (asked: Language | undefined) =>
  otherLanguages().find((language) => language === asked) ?? otherLanguages()[0]

/** Inside a sentence: "tiếng Anh", but "English". */
export const languageInText = (language: Language) =>
  own === 'vi' ? lowerFirst(languageLabels[language]) : languageLabels[language]

export const wordKinds = ['category', 'collection', 'option', 'spec', 'delivery'] as const
export type WordKind = (typeof wordKinds)[number]
export const translationKinds = ['product', ...wordKinds] as const
export type TranslationKind = (typeof translationKinds)[number]
export const translationKindLabels: Record<TranslationKind, string> = {
  product: t('Sản phẩm'),
  category: t('Danh mục'),
  collection: t('Bộ sưu tập'),
  option: t('Phân loại // of a product'),
  spec: t('Thông số'),
  delivery: t('Cách giao'),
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
  missing: t('Chưa dịch xong'),
  outdated: t('Bản gốc đã đổi'),
  done: t('Đã dịch'),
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

export const wordsQuery = (query: ListQuery & { kind: WordKind }) =>
  queryOptions({
    queryKey: ['translations', 'words', query],
    queryFn: ({ signal }) =>
      http.get('/translations/words', pageSchema(wordSchema), { query: { ...query }, signal }),
  })

const productPath = (id: number, language: Language) => `/products/${id}/translations/${language}`

export const productTranslationQuery = (id: number, language: Language) =>
  queryOptions({
    queryKey: ['translations', 'product', id, language],
    queryFn: async ({ signal }) => {
      try {
        return await http.get(productPath(id, language), productSchema, { signal })
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) throw notFound()
        throw error
      }
    },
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

interface ProductTranslationInput {
  translatedTitle?: string
  translatedDescription?: string
  words?: Array<WordInput>
  seen?: Record<string, unknown>
}

export const saveProductTranslation = (id: number, language: Language) =>
  mutationOptions({
    mutationFn: (body: ProductTranslationInput) =>
      http.patch(productPath(id, language), productSchema, { body }),
    onSuccess: async (saved, _body, _onMutateResult, { client }) => {
      const { queryKey } = productTranslationQuery(id, language)
      await client.cancelQueries({ queryKey, exact: true })
      client.setQueryData(queryKey, saved)
      await invalidate(client, queryKey)
    },
    onError: (error, _body, _onMutateResult, { client }) =>
      isOutdated(error) ? invalidate(client) : undefined,
  })

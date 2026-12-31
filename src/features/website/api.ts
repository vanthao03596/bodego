import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { MutationOptions, QueryClient, QueryKey } from '@tanstack/react-query'
import type { z } from 'zod'

import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import { isOutdated } from '../../lib/crud/seen'
import { createSettings } from '../../lib/crud/settings'
import {
  MAX_PAGES,
  copyOfPage,
  lookFields,
  pageContentSchema,
  pageFields,
  pageRowSchema,
  pageSchema,
  websiteContentSchema,
  websiteSettingsSchema,
  websiteVersionsSchema,
} from './model'
import type {
  Content,
  ContentInput,
  Edited,
  OwnPage,
  PageDetails,
  PageRow,
  WebsiteLook,
  WebsiteSettings,
} from './model'

type Changes<T> = Partial<ContentInput<T>> & { seen?: object }

export const pagesResource = createResource<
  OwnPage,
  Partial<ContentInput<PageDetails>>,
  Changes<PageDetails>,
  PageRow
>({ key: 'website-pages', path: '/website-pages', schema: pageSchema, row: pageRowSchema })

/** Starts another page with what is in this one, or in its draft. */
export const copyPage = mutationOptions({
  mutationFn: async (id: number) =>
    pagesResource.api.create(copyOfPage(await pagesResource.api.get(id))),
  onSuccess: (copy, _id, _result, { client }) => pagesResource.saved(client, copy),
})

/** All of them: there can't be more. */
export const allPagesQuery = pagesResource.queries.list({ pageSize: MAX_PAGES })

interface Source<T extends object, TRecord extends Edited<T>> {
  /** What can be edited besides the blocks. */
  fields: ReadonlyArray<keyof T>
  record: { queryKey: QueryKey }
  publish: MutationOptions<TRecord, Error, Changes<T>>
  paths: { record: string; draft: string; versions: string }
  schema: z.ZodType<TRecord>
  content: z.ZodType<Content<T>>
}

/** What the editor needs of the API, for the home page or for a page of the shop's own. */
function createEditorApi<T extends object, TRecord extends Edited<T>>({
  fields,
  record: { queryKey },
  publish,
  paths,
  schema,
  content,
}: Source<T, TRecord>) {
  const keep = async (client: QueryClient, saved: TRecord) => {
    await client.cancelQueries({ queryKey, exact: true })
    client.setQueryData<TRecord>(queryKey, saved)
    // The library says which images are in use, and the list which pages have a draft.
    await Promise.all([
      client.invalidateQueries({ queryKey: ['images'] }),
      client.invalidateQueries({ queryKey: pagesResource.keys.lists }),
    ])
  }
  /** Someone else was first: what they saved is shown next. */
  const afterError = (error: Error, client: QueryClient) =>
    isOutdated(error) ? client.invalidateQueries({ queryKey, exact: true }) : undefined
  return {
    fields,
    publish,
    saveDraft: mutationOptions({
      mutationFn: (body: Changes<T>) => http.patch(paths.draft, schema, { body }),
      onSuccess: (saved, _input, _result, { client }) => keep(client, saved),
      onError: (error, _input, _result, { client }) => afterError(error, client),
    }),
    /** Answers with what customers see. */
    discardDraft: mutationOptions({
      mutationFn: async (savedAt: string) => {
        await http.delete(paths.draft, { query: { savedAt } })
        return http.get(paths.record, schema)
      },
      onSuccess: (live, _savedAt, _result, { client }) => keep(client, live),
      onError: (error, _savedAt, _result, { client }) => afterError(error, client),
    }),
    versions: queryOptions({
      queryKey: [paths.versions],
      queryFn: ({ signal }) => http.get(paths.versions, websiteVersionsSchema, { signal }),
    }),
    version: (id: number) =>
      // oxlint-disable-next-line @tanstack/query/exhaustive-deps -- the path decides what is in it
      queryOptions({
        queryKey: [paths.versions, id],
        queryFn: ({ signal }) => http.get(`${paths.versions}/${id}`, content, { signal }),
      }),
  }
}
export type EditorApi<T extends object, TRecord extends Edited<T>> = ReturnType<
  typeof createEditorApi<T, TRecord>
>

const website = createSettings<WebsiteSettings, Changes<WebsiteLook>>(
  'website-settings',
  websiteSettingsSchema,
)
export const websiteSettingsQuery = website.query
export const websiteApi = createEditorApi<WebsiteLook, WebsiteSettings>({
  fields: lookFields,
  record: website.query,
  publish: website.save,
  paths: { record: '/website-settings', draft: '/website-draft', versions: '/website-versions' },
  schema: websiteSettingsSchema,
  content: websiteContentSchema,
})
/** What the website looks like now, without what is in the draft. */
export const liveLookQuery = websiteApi.version(0)

export function pageApi(id: number) {
  const record = `/website-pages/${id}`
  return createEditorApi<PageDetails, OwnPage>({
    fields: pageFields,
    record: pagesResource.queries.detail(id),
    publish: pagesResource.mutations.update(id),
    paths: { record, draft: `${record}/draft`, versions: `${record}/versions` },
    schema: pageSchema,
    content: pageContentSchema,
  })
}

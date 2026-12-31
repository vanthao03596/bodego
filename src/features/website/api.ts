import { hashKey, mutationOptions, queryOptions } from '@tanstack/react-query'
import type { MutationOptions, QueryClient, QueryKey } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import { isOutdated } from '../../lib/crud/seen'
import { createSettings } from '../../lib/crud/settings'
import { loadQuery } from '../../lib/route-loading'
import {
  MAX_PAGES,
  copyOfPage,
  lookFields,
  onlyScheduled,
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
import type { Plan } from './times'

type Changes<T> = Partial<ContentInput<T>> & { seen?: object }
interface ScheduleChanges<T> extends Partial<Plan> {
  changes?: Changes<T>
  /** Whether it was running when the version was opened. */
  running: boolean
}

export const pagesResource = createResource<
  OwnPage,
  Partial<ContentInput<PageDetails>>,
  Changes<PageDetails>,
  PageRow
>({ key: 'website-pages', path: '/website-pages', schema: pageSchema, row: pageRowSchema })

/** Starts another page with what is in this one, in its draft, or in the first version that customers will see. */
export const copyPage = mutationOptions({
  mutationFn: async (id: number) => {
    const page = await pagesResource.api.get(id)
    const { schedule } = pageApi(id)
    const source = onlyScheduled(page) ? await http.get(schedule.path, pageSchema) : page
    return pagesResource.api.create(copyOfPage(source))
  },
  onSuccess: (copy, _id, _result, { client }) => pagesResource.saved(client, copy),
})

/** All of them: there can't be more. */
export const allPagesQuery = pagesResource.queries.list({ pageSize: MAX_PAGES })

interface Source<T extends object, TRecord extends Edited<T>> {
  /** What can be edited besides the blocks. */
  fields: ReadonlyArray<keyof T>
  record: { queryKey: QueryKey }
  publish: MutationOptions<TRecord, Error, Changes<T>>
  paths: { record: string; draft: string; versions: string; schedule: string }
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
  /** The version that waits, by when that was saved: the next one is another version. */
  const waiting = (savedAt: string | undefined) =>
    // oxlint-disable-next-line @tanstack/query/exhaustive-deps -- the path decides what is in it
    queryOptions({
      queryKey: [paths.schedule, savedAt],
      queryFn: ({ signal }) => http.get(paths.schedule, schema, { signal }),
      enabled: savedAt !== undefined,
    })
  /** What customers see can be another version now, and with it all that is known about the website. */
  const turn = async (client: QueryClient, saved: TRecord, next?: TRecord) => {
    await client.cancelQueries({ queryKey, exact: true })
    client.setQueryData<TRecord>(queryKey, saved)
    if (next) client.setQueryData<TRecord>(waiting(next.schedule?.savedAt).queryKey, next)
    const record = hashKey(queryKey)
    await client.invalidateQueries({
      predicate: (query) => query.queryHash !== record && query.queryKey[0] !== paths.schedule,
    })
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
    schedule: {
      path: paths.schedule,
      query: waiting,
      /** Shows customers what is in the editor at a time. Answers with what staff go on from. */
      plan: mutationOptions({
        mutationFn: (body: Changes<T> & Plan) => http.put(paths.schedule, schema, { body }),
        onSuccess: (saved, _input, _result, { client }) => turn(client, saved),
        onError: (error, _input, _result, { client }) => afterError(error, client),
      }),
      /** Changes the version that waits, its times, or both. Answers with both versions. */
      save: mutationOptions({
        mutationFn: async ({ changes, ...times }: ScheduleChanges<T>) => {
          const body = { ...changes, ...times }
          const saved = await http.patch(paths.schedule, schema, { body })
          const waits = saved.schedule && !saved.schedule.hides
          return { saved, next: waits ? await http.get(paths.schedule, schema) : undefined }
        },
        onSuccess: ({ saved, next }, _input, _result, { client }) => turn(client, saved, next),
        onError: (error, _input, _result, { client }) => afterError(error, client),
      }),
      /** Or ends it, if it's running. Answers with what staff go on from. */
      callOff: mutationOptions({
        mutationFn: async (savedAt: string) => {
          await http.delete(paths.schedule, { query: { savedAt } })
          return http.get(paths.record, schema)
        },
        onSuccess: (saved, _savedAt, _result, { client }) => turn(client, saved),
        onError: (error, _savedAt, _result, { client }) => afterError(error, client),
      }),
    },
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

/** With `scheduled`, the version that waits for its time is open instead of the page. */
export const scheduledSearch = z.object({ scheduled: z.boolean().optional().catch(undefined) })

/**
 * Loads the version that waits, for a page that opens with it. Whether it does: not without one,
 * and always when customers have never seen the page, as there is nothing else of it.
 */
export async function loadScheduled<T extends object, TRecord extends Edited<T>>(
  client: QueryClient,
  api: EditorApi<T, TRecord>,
  { schedule }: TRecord,
  wanted: boolean,
) {
  if (!wanted || !schedule || schedule.hides) return false
  await loadQuery(client, api.schedule.query(schedule.savedAt))
  return true
}

const website = createSettings<WebsiteSettings, Changes<WebsiteLook>>(
  'website-settings',
  websiteSettingsSchema,
)
export const websiteSettingsQuery = website.query
export const websiteApi = createEditorApi<WebsiteLook, WebsiteSettings>({
  fields: lookFields,
  record: website.query,
  publish: website.save,
  paths: {
    record: '/website-settings',
    draft: '/website-draft',
    versions: '/website-versions',
    schedule: '/website-schedule',
  },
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
    paths: {
      record,
      draft: `${record}/draft`,
      versions: `${record}/versions`,
      schedule: `${record}/schedule`,
    },
    schema: pageSchema,
    content: pageContentSchema,
  })
}

import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { createSettings } from '../../lib/crud/settings'
import { websiteLookSchema, websiteSettingsSchema, websiteVersionsSchema } from './model'
import type { WebsiteInput, WebsiteSettings } from './model'

export const { query: websiteSettingsQuery, save: publishWebsite } = createSettings<
  WebsiteSettings,
  Partial<WebsiteInput>
>('website-settings', websiteSettingsSchema)

/** Someone else was first: what they saved is shown next. */
const afterError = (error: Error, client: QueryClient) =>
  isOutdated(error) ? client.invalidateQueries(websiteSettingsQuery) : undefined

export const saveWebsiteDraft = mutationOptions({
  mutationFn: (body: Partial<WebsiteInput> & { seen?: object }) =>
    http.patch('/website-draft', websiteSettingsSchema, { body }),
  onSuccess: async (saved, _input, _result, { client }) => {
    await client.cancelQueries(websiteSettingsQuery)
    client.setQueryData(websiteSettingsQuery.queryKey, saved)
    // The library says which images are in use.
    await client.invalidateQueries({ queryKey: ['images'] })
  },
  onError: (error, _input, _result, { client }) => afterError(error, client),
})

/** Answers with what customers see. */
export const discardWebsiteDraft = mutationOptions({
  mutationFn: async (savedAt: string) => {
    await http.delete('/website-draft', { query: { savedAt } })
    return http.get('/website-settings', websiteSettingsSchema)
  },
  onSuccess: async (live, _savedAt, _result, { client }) => {
    await client.cancelQueries(websiteSettingsQuery)
    client.setQueryData(websiteSettingsQuery.queryKey, live)
  },
  onError: (error, _input, _result, { client }) => afterError(error, client),
})

export const websiteVersionsQuery = queryOptions({
  queryKey: ['website-versions'],
  queryFn: ({ signal }) => http.get('/website-versions', websiteVersionsSchema, { signal }),
})

export const websiteVersionQuery = (id: number) =>
  queryOptions({
    queryKey: ['website-versions', id],
    queryFn: ({ signal }) => http.get(`/website-versions/${id}`, websiteLookSchema, { signal }),
  })

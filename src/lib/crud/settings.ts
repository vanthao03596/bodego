import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { z } from 'zod'

import { http } from '../api/http'
import { isOutdated } from './seen'

interface SettingsOptions<T> {
  /** Loads what a page needs before it shows the settings. */
  prepare?: (settings: T) => Promise<T>
  /** Puts saved ones to use, before the data on screen is read again. */
  apply?: (settings: T, client: QueryClient) => void
}

/** Query and mutation options for settings that the shop has once, at `/<key>`. */
export function createSettings<T extends object, TInput = Partial<T>>(
  key: string,
  schema: z.ZodType<T>,
  { prepare = async (settings) => settings, apply }: SettingsOptions<T> = {},
) {
  const path = `/${key}`
  const load = async (signal: AbortSignal) => prepare(await http.get(path, schema, { signal }))
  const query = queryOptions({ queryKey: [key], queryFn: ({ signal }) => load(signal) })
  const save = mutationOptions({
    /** `seen` is what the settings were when the form was opened. */
    mutationFn: async (body: TInput & { seen?: object }) =>
      prepare(await http.patch(path, schema, { body })),
    onSuccess: async (saved, _body, _onMutateResult, { client }) => {
      await client.cancelQueries({ queryKey: query.queryKey })
      apply?.(saved, client)
      // Drafts, parcels and reports are worked out again with them.
      await client.invalidateQueries()
      client.setQueryData(query.queryKey, saved)
    },
    onError: (error, _body, _onMutateResult, { client }) =>
      isOutdated(error) ? client.invalidateQueries(query) : undefined,
  })
  return { query, save }
}

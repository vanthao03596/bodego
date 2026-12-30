import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { ApiError } from '../../lib/api/errors'
import { http } from '../../lib/api/http'
import type { QueryParams } from '../../lib/api/types'
import { pageSchema } from '../../lib/api/types'
import { resizeImage } from '../../lib/resize-image'
import {
  foldersSchema,
  mediaDetailSchema,
  mediaImageSchema,
  nameFrom,
  newFolderSchema,
  storageSchema,
} from './model'
import type { Folder, LibraryView, Sort } from './model'

const keys = {
  all: ['images'] as const,
  lists: ['images', 'list'] as const,
}

/** How many images come at once. */
export const PAGE = 100
/** How many the API moves or deletes at once, and so how many can be chosen. */
export const MAX_CHOSEN = 5000

const order: Record<Sort, QueryParams> = {
  newest: { sort: 'createdAt', dir: 'desc' },
  oldest: { sort: 'createdAt', dir: 'asc' },
  name: { sort: 'name', dir: 'asc' },
  size: { sort: 'size', dir: 'desc' },
}
const queryOf = ({ place, q, sort }: LibraryView): QueryParams => ({
  q,
  ...order[sort],
  ...(typeof place === 'number' ? { folderId: place } : { place }),
})

const imagePageSchema = pageSchema(mediaImageSchema)

/** Only the pages that are on screen are loaded, however far down that is. */
export const imagesQuery = (view: LibraryView, page: number) =>
  queryOptions({
    queryKey: [...keys.lists, view, page] as const,
    queryFn: ({ signal }) =>
      http.get('/images', imagePageSchema, {
        query: { ...queryOf(view), page, pageSize: PAGE },
        signal,
      }),
  })

const chosenSchema = z.array(
  mediaImageSchema.pick({ id: true, name: true, size: true, uses: true }),
)

/** The first `MAX_CHOSEN` images, to choose more than what is loaded. */
export const allImagesQuery = (view: LibraryView) =>
  queryOptions({
    queryKey: [...keys.all, 'all', view] as const,
    queryFn: ({ signal }) =>
      http.get('/images/all', chosenSchema, { query: queryOf(view), signal }),
  })

export const isGone = (error: unknown) => error instanceof ApiError && error.status === 404

export const imageQuery = (id: string) =>
  queryOptions({
    queryKey: [...keys.all, 'detail', id] as const,
    queryFn: ({ signal }) => http.get(`/images/${id}`, mediaDetailSchema, { signal }),
    retry: (failures, error) => !isGone(error) && failures < 3,
  })

export const foldersQuery = queryOptions({
  queryKey: [...keys.all, 'folders'],
  queryFn: ({ signal }) => http.get('/image-folders', foldersSchema, { signal }),
})

export const storageQuery = queryOptions({
  queryKey: ['image-storage'],
  queryFn: ({ signal }) => http.get('/image-storage', storageSchema, { signal }),
  // The server tries to write a file each time.
  staleTime: 300_000,
})

/**
 * Loads what is on screen again, and drops the rest until someone opens it. `gone` are images that
 * can still be on screen for a moment, but not be loaded anymore.
 */
export function refreshImages(client: QueryClient, gone: ReadonlyArray<string> = []) {
  client.removeQueries({ queryKey: keys.lists, type: 'inactive' })
  return client.invalidateQueries({
    queryKey: keys.all,
    predicate: ({ queryKey }) => !gone.includes(String(queryKey[2])),
  })
}

/** In hexadecimal, or nothing where the browser doesn't offer it: only over HTTPS. */
async function sha256(file: Blob) {
  if (!globalThis.crypto?.subtle) return ''
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Drawing a moving picture again would leave its first frame. The API takes up to 5 MB. */
const small = async (file: Blob) =>
  file.type === 'image/gif' && file.size <= 5 << 20 ? file : resizeImage(file)

/** Makes the file small, and remembers what it was made from, to notice the same one again. */
export async function prepareImage(file: File) {
  const source = await sha256(file)
  return { body: await small(file), source }
}

const storedSchema = mediaImageSchema.extend({
  /** The same file was there already, so this is that one. */
  existing: z.boolean(),
})

/** Stores an image that's ready. */
export const storeImage = (
  { body, source }: { body: Blob; source: string },
  name: string,
  folderId: number | null = null,
) => http.post('/images', storedSchema, { body, query: { name, folderId, source } })

/** Stores a file, made smaller first. It stays in the library, whatever happens with the form. */
export const uploadImage = async (file: File) =>
  storeImage(await prepareImage(file), nameFrom(file))

/** The result of a crop, which is ready as it is, as an image of its own. */
export const addImage = () =>
  mutationOptions({
    mutationFn: ({ body, name, folderId }: { body: Blob; name: string; folderId: number | null }) =>
      storeImage({ body, source: '' }, name, folderId),
    onSuccess: (_image, _values, _onMutateResult, { client }) => refreshImages(client),
  })

/** Shows another file wherever the image is shown. It gets a new ID, and old links lead to it. */
export const replaceImage = (id: string) =>
  mutationOptions({
    mutationFn: async (file: Blob) =>
      http.post(`/images/${id}/replace`, mediaImageSchema, { body: await small(file) }),
    // Products and the website have the new ID now too.
    onSuccess: async (_image, _file, _onMutateResult, { client }) => {
      await client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== keys.all[0] })
      await refreshImages(client, [id])
    },
  })

export const renameImage = () =>
  mutationOptions({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      http.patch(`/images/${id}`, mediaImageSchema, { body: { name } }),
    onSuccess: (_image, _values, _onMutateResult, { client }) => refreshImages(client),
  })

const countSchema = z.object({ count: z.number().int() })
type Many = { ids: ReadonlyArray<string> }

export const moveImages = () =>
  mutationOptions({
    mutationFn: (body: Many & { folderId: number | null }) =>
      http.post('/images/move', countSchema, { body }),
    onSuccess: (_result, _body, _onMutateResult, { client }) => refreshImages(client),
  })

/** Those that something shows by now stay. */
export const deleteImages = () =>
  mutationOptions({
    mutationFn: (body: Many) => http.post('/images/delete', countSchema, { body }),
    onSuccess: (_result, { ids }, _onMutateResult, { client }) => refreshImages(client, ids),
  })

type FolderFields = Partial<Pick<Folder, 'name' | 'parentId'>>

export const addFolder = () =>
  mutationOptions({
    mutationFn: (body: FolderFields) => http.post('/image-folders', newFolderSchema, { body }),
    onSuccess: (_folder, _body, _onMutateResult, { client }) =>
      client.invalidateQueries(foldersQuery),
  })

export const changeFolder = (id: number) =>
  mutationOptions({
    mutationFn: (body: FolderFields) =>
      http.patch(`/image-folders/${id}`, newFolderSchema, { body }),
    onSuccess: (_folder, _body, _onMutateResult, { client }) => refreshImages(client),
  })

/** What's in it moves one up. */
export const deleteFolder = () =>
  mutationOptions({
    mutationFn: (id: number) => http.delete(`/image-folders/${id}`),
    onSuccess: (_data, _id, _onMutateResult, { client }) => {
      // Not waited for: the page has to leave the folder before it misses it.
      void refreshImages(client)
    },
  })

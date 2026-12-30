import type { Folder, MediaImage, MediaUse } from '../features/media/model'
import type { fakeApi } from './app'

/** An image as the API sends it, also after an upload. */
export const image = (id: string, changes: Partial<MediaImage> = {}): MediaImage => ({
  id,
  name: id,
  folderId: null,
  contentType: 'image/webp',
  size: 120_000,
  width: 800,
  height: 800,
  createdAt: '2026-12-01T00:00:00Z',
  uses: 0,
  ...changes,
})
export const stored = (id: string) => ({ ...image(id), existing: false })

/** The library in the API: what a test does to it shows the next time something asks. */
export function fakeLibrary(
  api: ReturnType<typeof fakeApi>,
  start: { images: Array<MediaImage>; folders?: Array<Omit<Folder, 'count'>> },
) {
  const library = {
    images: start.images,
    folders: start.folders ?? [],
    usedBy: {} as Record<string, Array<MediaUse>>,
  }
  const count = (some: (one: MediaImage) => boolean) => library.images.filter(some).length
  const found = (query: URLSearchParams) =>
    library.images.filter(
      ({ name, folderId, uses }) =>
        name.toLowerCase().includes((query.get('q') ?? '').toLowerCase()) &&
        (!query.get('folderId') || folderId === Number(query.get('folderId'))) &&
        (query.get('place') !== 'loose' || folderId === null) &&
        (query.get('place') !== 'unused' || uses === 0),
    )
  const chosen = (body: unknown) => {
    const { ids } = body as { ids: Array<string> }
    return library.images.filter(({ id }) => ids.includes(id))
  }

  api.on['GET /v1/images'] = (_body, query) => {
    const all = found(query)
    const page = Number(query.get('page'))
    const pageSize = Number(query.get('pageSize'))
    return {
      items: all.slice((page - 1) * pageSize, page * pageSize),
      total: all.length,
      page,
      pageSize,
      pageCount: Math.ceil(all.length / pageSize),
    }
  }
  api.on['GET /v1/images/all'] = (_body, query) => found(query)
  api.on['POST /v1/images'] = (_body, query) => {
    const added = image(`new-${library.images.length + 1}`, {
      name: query.get('name') ?? '',
      folderId: query.get('folderId') ? Number(query.get('folderId')) : null,
    })
    library.images = [added, ...library.images]
    return { ...added, existing: false }
  }
  api.on['POST /v1/images/move'] = (body) => {
    const moved = chosen(body)
    const { folderId } = body as { folderId: number | null }
    library.images = library.images.map((one) => (moved.includes(one) ? { ...one, folderId } : one))
    return { count: moved.length }
  }
  api.on['POST /v1/images/delete'] = (body) => {
    const gone = chosen(body).filter(({ uses }) => uses === 0)
    library.images = library.images.filter((one) => !gone.includes(one))
    return { count: gone.length }
  }
  api.on['GET /v1/image-folders'] = () => ({
    folders: library.folders.map((folder) => ({
      ...folder,
      count: count(({ folderId }) => folderId === folder.id),
    })),
    count: library.images.length,
    size: 1_500_000,
    loose: count(({ folderId }) => folderId === null),
    unused: count(({ uses }) => uses === 0),
    unusedSize: 500_000,
  })
  api.on['POST /v1/image-folders'] = (body) => {
    const added = { ...(body as Omit<Folder, 'id' | 'count'>), id: library.folders.length + 1 }
    library.folders = [...library.folders, added]
    return { ...added, count: 0 }
  }
  api.on['GET /v1/image-storage'] = () => ({
    store: 's3',
    where: 'shop',
    waiting: 0,
    stuck: 0,
    works: true,
  })
  api.fallback = (method, path, body) => {
    const id = path.match(/^\/v1\/images\/([\w-]+)$/)?.[1]
    if (!id) return undefined
    if (method === 'PATCH')
      library.images = library.images.map((one) =>
        one.id === id ? { ...one, ...(body as Partial<MediaImage>) } : one,
      )
    const one = library.images.find((some) => some.id === id)
    return one && { ...one, createdBy: 'Grace', usedBy: library.usedBy[id] ?? [] }
  }
  return library
}

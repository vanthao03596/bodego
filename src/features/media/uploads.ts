import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { ApiError } from '../../lib/api/errors'
import { errorMessage } from '../../lib/utils'
import { prepareImage, refreshImages, storeImage } from './api'
import { nameFrom } from './model'
import type { MediaImage } from './model'

/*
 * Files on their way to the library. They are here and not in the page, so that they go on while
 * someone works on another one.
 */

export interface Upload {
  key: number
  file: File
  folderId: number | null
  /** `existing`: the library had it already. */
  state: 'waiting' | 'uploading' | 'done' | 'existing' | 'failed'
  error?: string
  /** Trying again can help: the file itself is fine. */
  again?: boolean
  image?: MediaImage
  onUploaded?: (image: MediaImage) => void
}

/** Sent at once. Browsers open up to six connections, and the pages need some. */
const AT_ONCE = 3
/** Between two times that the lists show what has arrived, in milliseconds. */
const REFRESH = 2000

let uploads: ReadonlyArray<Upload> = []
let lastKey = 0
let running = 0
let refreshed = 0
/** Resolves when the photo that a phone makes smaller is done. */
let preparing: Promise<unknown> = Promise.resolve()
const listeners = new Set<() => void>()

function set(next: ReadonlyArray<Upload>) {
  uploads = next
  for (const listener of listeners) listener()
}
const change = (key: number, changes: Partial<Upload>) =>
  set(uploads.map((upload) => (upload.key === key ? { ...upload, ...changes } : upload)))

/** One at a time on a phone, where decoding several large photos at once can crash the browser. */
function prepare(file: File) {
  if (!window.matchMedia('(pointer: coarse)').matches) return prepareImage(file)
  const ready = preparing.then(() => prepareImage(file))
  preparing = ready.catch(() => {})
  return ready
}

const warn = (event: BeforeUnloadEvent) => event.preventDefault()

async function run(client: QueryClient) {
  if (running >= AT_ONCE) return
  running++
  window.addEventListener('beforeunload', warn)
  for (;;) {
    const next = uploads.find(({ state }) => state === 'waiting')
    if (!next) break
    const { key, file, folderId } = next
    change(key, { state: 'uploading' })
    try {
      const { existing, ...image } = await storeImage(await prepare(file), nameFrom(file), folderId)
      change(key, { state: existing ? 'existing' : 'done', image })
      next.onUploaded?.(image)
      if (Date.now() - refreshed > REFRESH) {
        refreshed = Date.now()
        void refreshImages(client)
      }
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : undefined
      if (status === 409 && folderId !== null) {
        // Someone deleted the folder meanwhile. The image is still welcome.
        change(key, { state: 'waiting', folderId: null })
        continue
      }
      const failed = {
        state: 'failed',
        error: errorMessage(cause),
        again: status !== undefined && ![413, 415].includes(status),
      } as const
      // Without a connection, or signed out, the others would only fail one by one.
      const all = status !== undefined && [0, 401, 403].includes(status)
      set(
        uploads.map((upload) =>
          upload.key === key || (all && upload.state === 'waiting')
            ? { ...upload, ...failed }
            : upload,
        ),
      )
    }
  }
  running--
  if (running > 0) return
  window.removeEventListener('beforeunload', warn)
  refreshed = 0
  void refreshImages(client)
}

export function addUploads(
  client: QueryClient,
  files: ReadonlyArray<File>,
  options: Pick<Upload, 'folderId' | 'onUploaded'>,
) {
  // The ones from before are read by now.
  const before = running > 0 ? uploads : uploads.filter(({ again }) => again)
  set([
    ...before,
    ...files.map((file): Upload => ({ key: ++lastKey, file, state: 'waiting', ...options })),
  ])
  for (let started = 0; started < AT_ONCE; started++) void run(client)
}

/** The chosen images with one that has arrived, in the order of the files and not of their arrival. */
export function withUploaded(ids: ReadonlyArray<string>, id: string) {
  const chosen = new Set([...ids, id])
  const arrived = new Set(uploads.flatMap(({ image }) => image?.id ?? []))
  return [
    ...[...chosen].filter((one) => !arrived.has(one)),
    ...[...arrived].filter((one) => chosen.has(one)),
  ]
}

export function retryUploads(client: QueryClient) {
  set(
    uploads.map((upload) =>
      upload.again ? { ...upload, state: 'waiting', error: undefined, again: false } : upload,
    ),
  )
  for (let started = 0; started < AT_ONCE; started++) void run(client)
}

/** Leaves out what hasn't started. What is on its way arrives. */
export const stopUploads = () => set(uploads.filter(({ state }) => state !== 'waiting'))
export const clearUploads = () => set([])

export const useUploads = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => uploads,
  )

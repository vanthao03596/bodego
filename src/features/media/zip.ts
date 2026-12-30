import { Zip, ZipPassThrough } from 'fflate'

import { ApiError } from '../../lib/api/errors'
import { m } from '../../lib/text'
import { imageUrl } from '../products/model'
import { fileName } from './model'
import type { Chosen } from './model'

/** It's put together in the browser, so there's an end to it. In bytes. */
export const MAX_ZIP = 1e9
const AT_ONCE = 4

/** The file of an image, or null when someone deleted it just now. */
async function read({ id, name }: Pick<Chosen, 'id' | 'name'>, signal?: AbortSignal) {
  let response: Response
  try {
    response = await fetch(imageUrl(id), { signal })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ApiError(m.couldnt_reach_server(), 0)
  }
  if (response.status === 404) return null
  if (!response.ok) throw new ApiError(m.server_had_problem(), response.status)
  const file = await response.blob()
  return { file, name: fileName({ name, contentType: file.type }) }
}

export async function readImage(image: Pick<Chosen, 'id' | 'name'>) {
  const found = await read(image)
  if (!found) throw new ApiError(m.not_found(), 404)
  return found
}

/** The files in one, as they are: images hardly get smaller. */
export async function zipImages(
  images: ReadonlyArray<Chosen>,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (done: number) => void },
) {
  // Blobs, which browsers can keep on the disk.
  const parts: Array<Blob> = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    parts.push(new Blob([chunk]))
  })
  const names = new Map<string, number>()
  for (let at = 0; at < images.length; at += AT_ONCE) {
    const found = await Promise.all(
      images.slice(at, at + AT_ONCE).map((image) => read(image, signal)),
    )
    for (const one of found) {
      if (!one) continue
      const same = (names.get(one.name) ?? 0) + 1
      names.set(one.name, same)
      const entry = new ZipPassThrough(
        same > 1 ? one.name.replace(/(\.\w+)$/, ` (${same})$1`) : one.name,
      )
      zip.add(entry)
      entry.push(new Uint8Array(await one.file.arrayBuffer()), true)
    }
    onProgress(Math.min(images.length, at + AT_ONCE))
  }
  zip.end()
  return new Blob(parts, { type: 'application/zip' })
}

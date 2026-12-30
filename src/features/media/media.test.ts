import { unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'

import { fileName, nameFrom, pathTo, within } from './model'
import { zipImages } from './zip'

afterEach(() => vi.unstubAllGlobals())

it('names images after files, and files after images', () => {
  // A Mac takes the letters apart.
  expect(nameFrom(new File([], 'Áo thun.v2.JPG'.normalize('NFD')))).toBe('Áo thun.v2')
  expect(fileName({ name: 'Áo 1/2: "mới"', contentType: 'image/webp' })).toBe('Áo 1-2- -mới-.webp')
})

it('finds the way to a folder, and what is below it', () => {
  const folder = (id: number, parentId: number | null) => ({
    id,
    parentId,
    name: `${id}`,
    count: 1,
  })
  const folders = [folder(3, 2), folder(1, null), folder(2, 1), folder(4, null)]
  expect(pathTo(folders, 3).map(({ id }) => id)).toEqual([1, 2, 3])
  expect(within(folders, 1).map(({ id }) => id)).toEqual([1, 2, 3])
})

it('puts images of the same name in one file, without those that are gone', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    url.includes('gone')
      ? new Response(null, { status: 404 })
      : new Response(url, { headers: { 'content-type': 'image/png' } }),
  )
  const zip = await zipImages(
    ['1', 'gone', '2'].map((id) => ({ id, name: 'Áo', size: 1, uses: 0 })),
    { signal: new AbortController().signal, onProgress: () => {} },
  )
  const found = unzipSync(new Uint8Array(await zip.arrayBuffer()))
  expect(Object.keys(found)).toEqual(['Áo.png', 'Áo (2).png'])
})

import { afterEach, expect, it, vi } from 'vitest'

import { resizeImage } from './resize-image'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// As in Safari, which writes a PNG when it's asked for WebP.
it.each([
  ['a photo', 255, 'image/jpeg'],
  ['something transparent', 0, 'image/png'],
])('makes %s small without WebP too', async (_, alpha, type) => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4000, height: 3000, close() {} }))
  const getImageData = () => ({ data: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, alpha]) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return { canvas: this, drawImage() {}, getImageData } as never
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, asked) =>
    done(new Blob(['x'], { type: asked === 'image/webp' ? 'image/png' : asked })),
  )
  expect((await resizeImage(new Blob(['x']))).type).toBe(type)
})

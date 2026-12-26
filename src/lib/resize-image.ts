/** Long enough for a full-width photo on a sharp screen. */
const MAX_SIDE = 2000

/**
 * Makes a photo from a phone small enough for a web page, in the browser, before
 * it's uploaded. Drawing it again also leaves out what the camera wrote into the
 * file, such as where the photo was taken.
 */
export async function resizeImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error("This file isn't an image that the browser can read.")
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error("This browser can't prepare images.")
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  // A browser that can't write WebP makes a PNG instead, which keeps transparency too.
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.85),
  )
  if (!blob) throw new Error('This image is too large for the browser. Make it smaller first.')
  return blob
}

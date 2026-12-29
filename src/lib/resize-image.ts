import { t } from './text'

/** Long enough for a full-width photo on a sharp screen. */
const MAX_SIDE = 2000

function isOpaque(context: CanvasRenderingContext2D) {
  const { width, height } = context.canvas
  const { data } = context.getImageData(0, 0, width, height)
  for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] < 255) return false
  return true
}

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
    throw new Error(t('Trình duyệt không đọc được tệp ảnh này.'))
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error(t('Trình duyệt này không xử lý được ảnh.'))
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const write = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85))
  let blob = await write('image/webp')
  // Safari can't write WebP and makes a PNG instead: many times larger for a photo, so only for what's transparent.
  if (blob?.type === 'image/png' && isOpaque(context)) blob = await write('image/jpeg')
  if (!blob) throw new Error(t('Ảnh quá lớn. Hãy thu nhỏ ảnh trước.'))
  return blob
}

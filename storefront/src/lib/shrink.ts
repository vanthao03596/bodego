/** Wide enough for the whole screen of a phone. */
const MOST_PIXELS = 1600

/** How large a photo becomes: as it is, or its longer side cut down to `MOST_PIXELS`. */
export function fitInside(width: number, height: number) {
  const scale = Math.min(1, MOST_PIXELS / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * A photo of a phone as a smaller JPEG, a few hundred kilobytes instead of several megabytes. It's the picture alone,
 * without the place where it was taken. Undefined for a file that this browser can't open.
 */
export async function shrinkPhoto(file: File): Promise<Blob | undefined> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { width, height } = fitInside(image.naturalWidth, image.naturalHeight)
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const pen = canvas.getContext('2d')
    if (!pen) return undefined
    // A JPEG has nothing to see through, and would show black there.
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, width, height)
    pen.drawImage(image, 0, 0, width, height)
    return await new Promise((done) => {
      canvas.toBlob((blob) => done(blob ?? undefined), 'image/jpeg', 0.85)
    })
  } catch {
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}

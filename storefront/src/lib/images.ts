/**
 * The files of an image to choose from: the API has copies in these widths (`copyWidths`), and the image itself, which is
 * 2000 pixels wide at most. For one that is smaller than a copy would be, the API gives the image itself.
 */
const files = [
  ['?width=480', 480],
  ['?width=800', 800],
  ['?width=1200', 1200],
  ['', 2000],
] as const

/**
 * How wide an image is, on phones and on wider screens. A browser multiplies it by how sharp the screen is, up to three
 * times on phones, and takes the next larger file. Where this says a bit less than the real width, that spares phones a
 * file twice as heavy that looks the same.
 */
const sizes = {
  /** Two beside each other on phones, which all take the copy of 480 pixels, and up to four on wider screens. */
  card: '(min-width: 48rem) 25vw, (min-width: 30rem) 50vw, 10rem',
  /**
   * From here on, as wide as a phone, which takes the copy of 1200 pixels at most. On wider screens, this one is beside
   * something else.
   */
  half: '(min-width: 48rem) 40vw, 90vw',
  /** The first photo of a product. */
  large: '(min-width: 48rem) 60vw, 90vw',
  full: '(min-width: 48rem) 100vw, 90vw',
  /** Within a long text. */
  text: '(min-width: 48rem) 45rem, 90vw',
}

/** `thumb` is up to 84 pixels wide: in the cart, in orders, and to choose a color. */
export type ImageSize = 'thumb' | keyof typeof sizes

/** What an `<img>` needs to show an image, so that phones don't load more of it than they can show. */
export function imageOf(id: string, size: ImageSize) {
  const src = `/images/${id}`
  if (size === 'thumb') return { src: `${src}?width=160` }
  return {
    src,
    srcSet: files.map(([copy, width]) => `${src}${copy} ${width}w`).join(', '),
    sizes: sizes[size],
  }
}

import type { Card } from './shop'

/** What another page knows of a product: all of its card, or only what it looks like. */
export type Glimpse = Pick<Card, 'title' | 'imageId'> & Partial<Card>

/**
 * What the page of a product will look like, as far as its card tells. It has to agree with
 * `firstChoices` and `photosOf`, which need the whole product. `asked` is the color in the address.
 */
export function foresee(known: Glimpse, asked?: string) {
  // The cart doesn't know how many photos there are, but most products have more than one.
  const { imageId, nextImageId = null, colors = [], photos = 2 } = known
  const color =
    colors.find(({ name }) => name === asked) ??
    colors.find(({ soldOut }) => !soldOut) ??
    colors.at(0)
  const ofColors = new Set(colors.flatMap((one) => [one.imageId, one.nextImageId]).filter(Boolean))
  /** Whether other colors have photos and this one doesn't. Then it has all of theirs. */
  const lacking = color !== undefined && !color.imageId && ofColors.size > 0
  const varied = colors.some((one) => one.nextImageId)
  // Such as a size chart, which goes with every color.
  const shared = varied ? 0 : photos - ofColors.size

  const ids = (color?.imageId ? [color.imageId, color.nextImageId] : [imageId, nextImageId]).filter(
    (id) => id !== null,
  )
  const count = color?.imageId ? ids.length + shared : photos
  return {
    color,
    lacking,
    /** An empty one is still on its way. */
    ids: [...ids, ...Array.from({ length: count - ids.length }, () => '')],
    /** Whether any color has several. */
    several:
      varied ||
      shared > (ofColors.size > 0 ? 0 : 1) ||
      (photos > 1 && ofColors.size > 0 && colors.some((one) => !one.imageId)),
  }
}

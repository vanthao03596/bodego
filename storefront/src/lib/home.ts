import { videoOf } from '../../../src/features/website/video'
import type { Block, Place, Shop } from './shop'

/** The collection that a block is about, as it is now, or else as the menu knows it. */
export function collectionOf(block: Block, { collections }: Shop): Place | undefined {
  const { type, source, collectionId, shelf } = block
  if (shelf) return shelf.place ?? undefined
  if (type === 'products' && source !== 'collection') return undefined
  if (type === 'collection' && collectionId === null) return collections.at(0)
  return collections.find(({ id }) => id === collectionId)
}

/** The categories of a block in the order of the menu, only the ones with something on sale. */
export const categoriesOf = ({ categoryIds }: Block, { categories }: Shop) =>
  categoryIds.length > 0 ? categories.filter(({ id }) => categoryIds.includes(id)) : categories

/** The first picture that staff chose, for where people share the page. */
export const firstPicture = (blocks: Array<Block>) =>
  blocks.flatMap(({ banners, image, html }) => [
    ...banners.map(({ imageId }) => imageId),
    ...(image ? [image.id] : []),
    ...(html?.match(/(?<=\/images\/)[0-9a-f-]{36}/)?.slice(0, 1) ?? []),
  ])[0] as string | undefined

/** Whether there's nothing to show. Customers don't see such a block. */
export function isEmpty(block: Block, shop: Shop) {
  const { type, source, shelf } = block
  switch (type) {
    case 'banner':
      return block.banners.length === 0
    case 'categories':
      return categoriesOf(block, shop).length === 0
    case 'collection':
    case 'products':
      if (shelf) return shelf.items.length === 0
      return (type === 'collection' || source === 'collection') && !collectionOf(block, shop)
    // It can't be saved without anything in it.
    case 'picture':
    case 'text':
      return false
    case 'article':
      return block.html === ''
    case 'questions':
    case 'reviews':
      return block.items?.length === 0
    case 'video':
      return !videoOf(block.video)
    case 'countdown':
      return block.secondsLeft <= 0
    case 'promises':
      return (
        shop.deliveries.length === 0 && shop.returnDays === 0 && shop.paymentMethods.length === 0
      )
  }
}

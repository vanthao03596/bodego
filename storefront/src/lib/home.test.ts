import { describe, expect, it } from 'vitest'

import { blockTypes } from '../../../src/features/website/preview'
import { categoriesOf, collectionOf, firstPicture, isEmpty } from './home'
import { toPreviewSchema } from './preview'
import { blocksSchema } from './shop'
import type { Block, Place, Shop } from './shop'

const place = (id: number, slug: string): Place => ({ id, slug, title: slug, imageId: null })
const shop = {
  categories: [place(1, 'ao'), place(2, 'quan')],
  collections: [place(7, 'linen'), place(8, 'giam-gia')],
  deliveries: [],
  returnDays: 0,
  paymentMethods: [],
} as unknown as Shop
const block = (changes: Partial<Block>): Block => ({
  id: 1,
  type: 'products',
  banners: [],
  categoryIds: [],
  collectionId: null,
  title: '',
  source: 'popular',
  look: 'grid',
  count: 8,
  image: null,
  side: 'left',
  body: '',
  button: '',
  link: 'none',
  slug: '',
  html: null,
  images: [],
  items: [],
  video: '',
  endsAt: null,
  secondsLeft: 0,
  shelf: null,
  ...changes,
})

describe('The blocks of the home page', () => {
  it('finds the collection that a block is about', () => {
    expect(collectionOf(block({ type: 'collection' }), shop)?.slug).toBe('linen')
    expect(collectionOf(block({ type: 'collection', collectionId: 8 }), shop)?.slug).toBe(
      'giam-gia',
    )
    expect(collectionOf(block({ collectionId: 8 }), shop)).toBeUndefined()
    expect(collectionOf(block({ source: 'collection', collectionId: 8 }), shop)?.slug).toBe(
      'giam-gia',
    )
  })

  it('shows the categories in the order of the menu, and all of them if none is chosen', () => {
    const slugs = (categoryIds: Array<number>) =>
      categoriesOf(block({ type: 'categories', categoryIds }), shop).map(({ slug }) => slug)
    expect(slugs([])).toEqual(['ao', 'quan'])
    expect(slugs([2, 1])).toEqual(['ao', 'quan'])
    // One without products on sale isn't in the menu either.
    expect(slugs([2, 3])).toEqual(['quan'])
  })

  it('leaves out what has nothing to show', () => {
    const shelf = { place: null, total: 0, from: null, items: [] }
    expect(isEmpty(block({ type: 'banner' }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'promises' }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'promises' }), { ...shop, returnDays: 7 })).toBe(false)
    expect(isEmpty(block({ type: 'categories', categoryIds: [3] }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'collection', collectionId: 9 }), shop)).toBe(true)
    expect(isEmpty(block({ shelf }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'article', html: '' }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'questions' }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'video', video: 'https://shop.vn/a.mp4' }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'countdown' }), shop)).toBe(true)
    expect(isEmpty(block({ type: 'countdown', secondsLeft: 1 }), shop)).toBe(false)
    expect(isEmpty(block({ type: 'video', video: 'https://youtu.be/dQw4w9WgXcQ' }), shop)).toBe(
      false,
    )
    // Its products are still on their way, or its text is.
    expect(isEmpty(block({}), shop)).toBe(false)
    expect(isEmpty(block({ type: 'article', html: null }), shop)).toBe(false)
    expect(isEmpty(block({ type: 'reviews', items: null }), shop)).toBe(false)
  })
})

it('shares a page with the first picture that staff chose', () => {
  const image = { id: 'workshop', width: 800, height: 600 }
  const banner = { imageId: 'hero' } as Block['banners'][number]
  const picture = block({ type: 'picture', image })
  expect(firstPicture([block({}), picture, block({ banners: [banner] })])).toBe('workshop')
  expect(firstPicture([block({ banners: [banner] }), picture])).toBe('hero')
  expect(firstPicture([block({})])).toBeUndefined()
  const id = '6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11'
  const html = `<p>Xưởng</p><figure><img src="/images/${id}" alt=""/></figure>`
  expect(firstPicture([block({ type: 'article', html }), picture])).toBe(id)
})

it('shows the page without what only a newer website has', () => {
  const blocks = [block({ id: 1 }), { id: 2, type: 'poll', url: 'x' }, block({ id: 3 })]
  expect(blocksSchema.parse(blocks).map(({ id }) => id)).toEqual([1, 3])
  expect(blocksSchema.safeParse([{ id: 1, type: 'text' }]).success).toBe(false)
  const button = { ...block({ type: 'text' }), link: 'blog' }
  expect(blocksSchema.parse([button])).toMatchObject([{ link: 'none' }])
})

describe('What the panel tells the preview', () => {
  const { shelf: _shelf, ...products } = block({})
  const names = Object.fromEntries(blockTypes.map((type) => [type, '']))
  const message = {
    from: 'panel',
    look: { logo: null, brandColor: '#2b3a63', groundColor: '#f3f1ec', fonts: 'modern' },
    title: null,
    blocks: [products],
    chosen: null,
    over: null,
    slide: 0,
    scrolls: 0,
    scale: 0.7,
    canAdd: true,
    still: false,
    texts: { names, add: '', nothing: '', start: '' },
  }
  it('is only heard in full', () => {
    const heard = (changes: object) => toPreviewSchema.safeParse({ ...message, ...changes }).success
    expect(heard({})).toBe(true)
    expect(heard({ from: 'elsewhere' })).toBe(false)
    expect(heard({ blocks: [{ ...products, type: 'script' }] })).toBe(false)
    // It goes into the styles of the page.
    expect(heard({ look: { ...message.look, brandColor: 'red}body{display:none' } })).toBe(false)
  })
})

import type { WebsiteSettings } from '../features/website/model'

type Block = WebsiteSettings['blocks'][number]

/** As the API sends them, on the home page and on the shop's own pages. */
export const banner: Block['banners'][number] = {
  id: 4,
  visible: true,
  layout: 'split',
  imageId: 'old-image',
  phoneImageId: null,
  title: 'Linen cho ngày nắng',
  body: '',
  button: '',
  link: 'category',
  linkId: 2,
  linkTitle: 'Áo',
}
export const block = (id: number, type: Block['type'], changes: Partial<Block> = {}): Block => ({
  id,
  type,
  visible: true,
  collectionId: null,
  collectionTitle: '',
  title: '',
  source: 'popular',
  look: 'grid',
  count: 8,
  categories: [],
  banners: [],
  imageId: null,
  side: 'left',
  body: '',
  button: '',
  link: 'none',
  linkId: null,
  linkTitle: '',
  html: '',
  items: [],
  video: '',
  endsAt: null,
  ...changes,
})

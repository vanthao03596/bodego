import { z } from 'zod'

import { counted } from '../../lib/format'
import { m } from '../../lib/text'
import { fontPairs, luminance, tooClose } from './look'
import type { Colors, FontPair } from './look'
import { blockTypes } from './preview'
import type { BlockType, LinkKind, PreviewBlock } from './preview'

export type { BlockType, LinkKind }
export { blockTypes }

export const blockTypeLabels: Record<BlockType, string> = {
  banner: m.website_block_banner(),
  collection: m.website_block_collection(),
  categories: m.website_block_categories(),
  products: m.website_block_products(),
  promises: m.website_block_promises(),
  picture: m.website_block_picture(),
  text: m.website_block_text(),
  article: m.website_block_article(),
}
export const blockTypeHints: Record<BlockType, string> = {
  banner: m.website_block_banner_hint(),
  collection: m.website_block_collection_hint(),
  categories: m.website_block_categories_hint(),
  products: m.website_block_products_hint(),
  promises: m.website_block_promises_hint(),
  picture: m.website_block_picture_hint(),
  text: m.website_block_text_hint(),
  article: m.website_block_article_hint(),
}

export const productSources = ['popular', 'newest', 'collection'] as const
export type ProductSource = (typeof productSources)[number]
export const productSourceLabels: Record<ProductSource, string> = {
  popular: m.website_source_popular(),
  newest: m.website_source_newest(),
  collection: m.website_source_collection(),
}

export const productLooks = ['grid', 'band'] as const
export type ProductLook = (typeof productLooks)[number]
export const productLookLabels: Record<ProductLook, string> = {
  grid: m.website_look_grid(),
  band: m.website_look_band(),
}
export const productCounts = [4, 8, 12] as const

export const bannerLayouts = ['split', 'picture'] as const
export type BannerLayout = (typeof bannerLayouts)[number]
export const bannerLayoutLabels: Record<BannerLayout, string> = {
  split: m.website_layout_split(),
  picture: m.website_layout_picture(),
}

export const pictureSides = ['left', 'right'] as const
export type PictureSide = (typeof pictureSides)[number]
export const pictureSideLabels: Record<PictureSide, string> = {
  left: m.website_side_left(),
  right: m.website_side_right(),
}

const linkKinds = ['none', 'all', 'newest', 'category', 'collection', 'product', 'page'] as const
export const linkKindLabels: Record<LinkKind, string> = {
  all: m.website_link_all(),
  newest: m.website_link_newest(),
  category: m.website_link_category(),
  collection: m.website_link_collection(),
  product: m.website_link_product(),
  page: m.website_link_page(),
  none: m.website_link_none(),
}
/** Links to one of many, which has to be chosen too. */
export const pointsAtOne = (link: LinkKind) =>
  link === 'category' || link === 'collection' || link === 'product' || link === 'page'

export const fontPairLabels: Record<FontPair, string> = {
  modern: m.website_fonts_modern(),
  plain: m.website_fonts_plain(),
  classic: m.website_fonts_classic(),
  elegant: m.website_fonts_elegant(),
  soft: m.website_fonts_soft(),
}

/** Colors that go well together. The first ones are what a new shop has. */
export const palettes: ReadonlyArray<Colors & { name: string }> = [
  { name: m.website_palette_indigo(), brandColor: '#2b3a63', groundColor: '#f3f1ec' },
  { name: m.website_palette_moss(), brandColor: '#3f4a2f', groundColor: '#f2f1e8' },
  { name: m.website_palette_clay(), brandColor: '#9a4526', groundColor: '#f7f1ea' },
  { name: m.website_palette_plum(), brandColor: '#5e2a43', groundColor: '#f6f0f0' },
  { name: m.website_palette_sea(), brandColor: '#0f5c63', groundColor: '#eef3f2' },
  { name: m.website_palette_charcoal(), brandColor: '#1f1f1f', groundColor: '#ffffff' },
]

const linkSchema = z.object({
  link: z.enum(linkKinds),
  /** Null once the category, collection, product or page is deleted. */
  linkId: z.number().int().nullable(),
  linkTitle: z.string(),
})

const bannerSchema = z.object({
  id: z.number().int(),
  visible: z.boolean(),
  layout: z.enum(bannerLayouts),
  /** Null in a draft that isn't finished, or once the image is deleted. */
  imageId: z.string().nullable(),
  phoneImageId: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  button: z.string(),
  ...linkSchema.shape,
})

const blockSchema = z.object({
  /** 0 for one that has only been in a draft. */
  id: z.number().int(),
  type: z.enum(blockTypes),
  visible: z.boolean(),
  /** Of a block about a collection, null is the first one of the shop. */
  collectionId: z.number().int().nullable(),
  collectionTitle: z.string(),
  title: z.string(),
  source: z.enum(productSources),
  look: z.enum(productLooks),
  count: z.number().int(),
  /** The ones to show. None: all of them. */
  categories: z.array(z.object({ id: z.number().int(), label: z.string() })),
  banners: z.array(bannerSchema),
  imageId: z.string().nullable(),
  side: z.enum(pictureSides),
  body: z.string(),
  button: z.string(),
  ...linkSchema.shape,
  html: z.string(),
})

type Block = z.infer<typeof blockSchema>

/** What is edited and published as a whole: `T` is everything in it besides the blocks. */
export type Content<T> = T & { blocks: Array<Block> }

/** The look of the whole website, with its home page. */
export const websiteContentSchema = z.object({
  logoImageId: z.string().nullable(),
  brandColor: z.string(),
  groundColor: z.string(),
  fonts: z.enum(fontPairs),
  blocks: z.array(blockSchema),
})
export type WebsiteLook = Omit<z.infer<typeof websiteContentSchema>, 'blocks'>
export const lookFields = [
  'logoImageId',
  'brandColor',
  'groundColor',
  'fonts',
] as const satisfies Array<keyof WebsiteLook>

/** A page of the shop's own, such as about us. */
export const pageContentSchema = z.object({
  title: z.string(),
  handle: z.string(),
  description: z.string(),
  /** Whether it's above the blocks. */
  showTitle: z.boolean(),
  inFooter: z.boolean(),
  blocks: z.array(blockSchema),
})
export type PageDetails = Omit<z.infer<typeof pageContentSchema>, 'blocks'>
export const pageFields = [
  'title',
  'handle',
  'description',
  'showTitle',
  'inFooter',
] as const satisfies Array<keyof PageDetails>

const editedShape = {
  /** Null: customers see all of this. */
  draft: z.object({ savedAt: z.string(), savedBy: z.string() }).nullable(),
  /** Empty if the shop has no website yet. */
  webUrl: z.string(),
}
/** What staff go on from: their draft, or what customers see. */
export type Edited<T> = Content<T> & z.infer<z.ZodObject<typeof editedShape>>

export const websiteSettingsSchema = websiteContentSchema.extend(editedShape)
export type WebsiteSettings = z.infer<typeof websiteSettingsSchema>

export const pageSchema = pageContentSchema.extend({
  ...editedShape,
  id: z.number().int(),
  visible: z.boolean(),
  /** What customers open. A draft can have another handle. */
  address: z.string(),
  /** Null: customers have never seen it. */
  publishedAt: z.string().nullable(),
})
export type OwnPage = z.infer<typeof pageSchema>

/** A page in the list. */
export const pageRowSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  handle: z.string(),
  visible: z.boolean(),
  inFooter: z.boolean(),
  publishedAt: z.string().nullable(),
  /** There are changes that customers don't see. */
  draft: z.boolean(),
})
export type PageRow = z.infer<typeof pageRowSchema>

export type PageState = 'visible' | 'hidden' | 'new'
export const pageStateOf = ({
  visible,
  publishedAt,
}: Pick<PageRow, 'visible' | 'publishedAt'>): PageState =>
  visible ? 'visible' : publishedAt ? 'hidden' : 'new'
export const pageStateLabels: Record<PageState, string> = {
  visible: m.website_page_visible(),
  hidden: m.website_page_hidden(),
  new: m.website_page_new(),
}

/** Where the website has a page: `storefront/src/routes/trang.$handle.tsx`. */
export const pagePath = (handle: string) => `/trang/${handle}`

export const websiteVersionsSchema = z.array(
  z.object({
    /** 0 is what customers see now. */
    id: z.number().int(),
    /** Null for the page that every shop starts with. */
    publishedAt: z.string().nullable(),
    publishedBy: z.string(),
  }),
)
export type WebsiteVersion = z.infer<typeof websiteVersionsSchema>[number]

/** As many as the API takes. */
export const MAX_PAGES = 100
export const MAX_BLOCKS = 20
export const MAX_BANNERS = 6
const MAX_BODY = 1000
const MAX_HTML = 50_000

const chosenSchema = z.object({ id: z.number(), title: z.string() })
/** A category, a collection, a product or a page that staff chose. */
export type Chosen = z.infer<typeof chosenSchema>

const linkFormSchema = z.object({ link: z.enum(linkKinds), target: chosenSchema.nullable() })
export type LinkForm = z.input<typeof linkFormSchema>
const hasTarget = ({ link, target }: LinkForm) => !pointsAtOne(link) || target !== null
const noTarget = { path: ['target'], error: m.website_choose_target() }

const bannerFormSchema = z
  .object({
    /** Below 0 for one that was added here. */
    id: z.number(),
    visible: z.boolean(),
    layout: z.enum(bannerLayouts),
    imageId: z.string().nullable(),
    phoneImageId: z.string().nullable(),
    title: z.string().trim().min(1, m.website_enter_title()).max(100),
    body: z.string().trim().max(300),
    button: z.string().trim().max(40),
    ...linkFormSchema.shape,
  })
  .refine(({ imageId }) => imageId !== null, { path: ['imageId'], error: m.website_add_image() })
  .refine(hasTarget, noTarget)
export type BannerForm = z.input<typeof bannerFormSchema>

/** The words of a formatted text on one line, also of one that was cut off. */
function wordsIn(html: string) {
  const text = html.replaceAll(/<[^>]*(>|$)/g, ' ')
  const { body } = new DOMParser().parseFromString(text, 'text/html')
  return body.textContent.replaceAll(/\s+/g, ' ').trim()
}
const hasImage = (html: string) => html.includes('<img ')

/** The kinds of blocks whose texts are all staff's own. */
const hasWords = (type: BlockType) => type === 'picture' || type === 'text'

const blockFormSchema = z
  .object({
    /** Below 0 for one that was added here. */
    id: z.number(),
    type: z.enum(blockTypes),
    visible: z.boolean(),
    collection: chosenSchema.nullable(),
    title: z.string().trim().max(100),
    source: z.enum(productSources),
    look: z.enum(productLooks),
    count: z.number(),
    /** Null: all of them. */
    categories: z.array(chosenSchema).nullable(),
    banners: z.array(bannerFormSchema),
    imageId: z.string().nullable(),
    side: z.enum(pictureSides),
    body: z
      .string()
      .trim()
      .max(MAX_BODY, m.enter_up_to_characters({ max: counted(MAX_BODY) })),
    button: z.string().trim().max(40),
    ...linkFormSchema.shape,
    html: z.string().max(MAX_HTML, m.products_text_is_too_long()),
  })
  .refine(
    ({ type, source, collection }) =>
      type !== 'products' || source !== 'collection' || collection !== null,
    { path: ['collection'], error: m.website_choose_collection() },
  )
  .refine(({ type, categories }) => type !== 'categories' || categories?.length !== 0, {
    path: ['categories'],
    error: m.website_choose_categories(),
  })
  .refine(({ type, visible, banners }) => type !== 'banner' || !visible || banners.length > 0, {
    path: ['banners'],
    error: m.website_add_first_banner(),
  })
  .refine(({ type, imageId }) => type !== 'picture' || imageId !== null, {
    path: ['imageId'],
    error: m.website_choose_image(),
  })
  .refine(({ type, title, body }) => !hasWords(type) || title !== '' || body !== '', {
    path: ['title'],
    error: m.website_enter_words(),
  })
  .refine(({ type, html }) => type !== 'article' || wordsIn(html) !== '' || hasImage(html), {
    path: ['html'],
    error: m.website_write_article(),
  })
  .refine(hasTarget, noTarget)
export type BlockForm = z.input<typeof blockFormSchema>

/** How light the ground has to be. The API refuses a darker one too. */
export const LIGHT_ENOUGH = 0.7

const websiteFormSchema = z
  .object({
    logoImageId: z.string().nullable(),
    brandColor: z.string(),
    groundColor: z
      .string()
      .refine((color) => luminance(color) >= LIGHT_ENOUGH, m.website_ground_too_dark()),
    fonts: z.enum(fontPairs),
    blocks: z.array(blockFormSchema),
  })
  .refine((colors) => !tooClose(colors), {
    path: ['brandColor'],
    error: m.website_brand_too_close(),
  })

const MAX_DESCRIPTION = 300
const pageFormSchema = z.object({
  title: z.string().trim().min(1, m.website_enter_page_title()).max(100),
  // Without one, the API makes it from the title.
  handle: z.string().regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, m.website_handle_format()),
  description: z
    .string()
    .trim()
    .max(MAX_DESCRIPTION, m.enter_up_to_characters({ max: counted(MAX_DESCRIPTION) })),
  showTitle: z.boolean(),
  inFooter: z.boolean(),
  blocks: z.array(blockFormSchema),
})

/** The same while it's edited. */
export type ContentForm<T> = T & { blocks: Array<BlockForm> }
export type WebsiteForm = ContentForm<WebsiteLook>
export type PageForm = ContentForm<PageDetails>

const toChosen = (id: number | null, title: string): Chosen | null =>
  id === null ? null : { id, title }
const withTarget = <T extends z.infer<typeof linkSchema>>({ linkId, linkTitle, ...rest }: T) => ({
  ...rest,
  target: toChosen(linkId, linkTitle),
})

let added = 0
/** For a block or banner that the API has no id for. */
const newId = () => --added

const toBlockForm = ({
  collectionId,
  collectionTitle,
  categories,
  banners,
  ...block
}: Block): BlockForm => ({
  ...withTarget(block),
  id: block.id || newId(),
  collection: toChosen(collectionId, collectionTitle),
  categories:
    categories.length > 0 ? categories.map(({ id, label }) => ({ id, title: label })) : null,
  banners: banners.map((banner) => ({ ...withTarget(banner), id: banner.id || newId() })),
})
/** `fields` are the ones besides the blocks: the API's answer has more than can be edited. */
export const toForm = <T extends object>(content: Content<T>, fields: ReadonlyArray<keyof T>) =>
  ({
    ...Object.fromEntries(fields.map((field) => [field, content[field]])),
    blocks: content.blocks.map(toBlockForm),
  }) as ContentForm<T>

const toWords = <T extends LinkForm & Record<'title' | 'body' | 'button', string>>({
  target,
  ...rest
}: T) => ({
  ...rest,
  title: rest.title.trim(),
  body: rest.body.trim(),
  button: rest.button.trim(),
  linkId: pointsAtOne(rest.link) && target ? target.id : null,
})
const toBlockInput = ({ collection, categories, banners, ...block }: BlockForm) => ({
  ...toWords(block),
  collectionId: collection?.id ?? null,
  categoryIds: categories?.map(({ id }) => id) ?? [],
  banners: banners.map((banner) => toWords(banner)),
})
/** What the API gets, whether it's finished or not. */
export const toInput = <T extends object>({ blocks, ...rest }: ContentForm<T>) =>
  ({ ...rest, blocks: blocks.map(toBlockInput) }) as unknown as ContentInput<T>
export type ContentInput<T> = T & { blocks: Array<ReturnType<typeof toBlockInput>> }

/** Something that has to be mended before customers can see the page. */
export interface Problem {
  /** The id of the block that it's in, or nothing for what isn't in one. */
  block?: number
  banner?: number
  field: string
  message: string
  /** Not even a draft can be saved with it. */
  always: boolean
}

const problemsOf = <T>(form: ContentForm<T>, error: z.ZodError | undefined) =>
  (error?.issues ?? []).map(({ code, path, message }): Problem => {
    const [part, index, field, place, inside] = path
    // No categories at all would come back as all of them.
    const always = code === 'too_big' || code === 'invalid_format' || field === 'categories'
    const problem = { message, always }
    if (part !== 'blocks') return { ...problem, field: String(part) }
    const block = form.blocks[Number(index)]
    return inside === undefined
      ? { ...problem, block: block.id, field: String(field) }
      : {
          ...problem,
          block: block.id,
          banner: block.banners[Number(place)].id,
          field: String(inside),
        }
  })
export const checkWebsite = (form: WebsiteForm) =>
  problemsOf(form, websiteFormSchema.safeParse(form).error)
export const checkPage = (form: PageForm) => problemsOf(form, pageFormSchema.safeParse(form).error)

export const newBanner = (): BannerForm => ({
  id: newId(),
  visible: true,
  layout: 'split',
  imageId: null,
  phoneImageId: null,
  title: '',
  body: '',
  button: '',
  link: 'all',
  target: null,
})
export const newBlock = (type: BlockType): BlockForm => ({
  id: newId(),
  type,
  visible: true,
  collection: null,
  title: '',
  source: 'popular',
  look: 'grid',
  count: 8,
  categories: null,
  banners: type === 'banner' ? [newBanner()] : [],
  imageId: null,
  side: 'left',
  body: '',
  button: '',
  link: 'none',
  target: null,
  html: '',
})
export const copyBlock = (block: BlockForm): BlockForm => ({
  ...block,
  id: newId(),
  banners: block.banners.map((banner) => ({ ...banner, id: newId() })),
})

/** What a new page can start with. The texts and images are still to be filled in. */
export const pageStarts = {
  blank: { showTitle: true, blocks: [] },
  article: { showTitle: true, blocks: ['article'] },
  about: { showTitle: true, blocks: ['picture', 'text', 'picture', 'promises'] },
  landing: { showTitle: false, blocks: ['banner', 'products', 'picture', 'promises'] },
} as const satisfies Record<string, { showTitle: boolean; blocks: Array<BlockType> }>
export type PageStart = keyof typeof pageStarts

export function newPage(title: string, start: PageStart): Partial<ContentInput<PageDetails>> {
  const { showTitle, blocks } = pageStarts[start]
  const turned = blocks.map((type, index) => ({
    ...newBlock(type),
    // Not all images on one side.
    side: index % 4 === 2 ? ('right' as const) : ('left' as const),
  }))
  return { title, ...asNew(toInput<{ showTitle: boolean }>({ showTitle, blocks: turned })) }
}

/** Without the ids of another page, or of the panel. */
const asNew = <T extends { blocks: ContentInput<object>['blocks'] }>(input: T): T => ({
  ...input,
  blocks: input.blocks.map((block) => ({
    ...block,
    id: 0,
    banners: block.banners.map((banner) => ({ ...banner, id: 0 })),
  })),
})

/** A copy has an address of its own, and isn't in the footer twice. */
export const copyOfPage = (page: OwnPage) => {
  const { handle: _handle, ...input } = toInput(toForm<PageDetails>(page, pageFields))
  const title = m.website_copy_of({ name: page.title })
  return asNew({ ...input, title: title.slice(0, 100), inFooter: false })
}

/** What a banner opens, in words. */
export const linkText = ({ link, target }: LinkForm) =>
  pointsAtOne(link)
    ? `${linkKindLabels[link]}: ${target?.title ?? m.website_no_target()}`
    : linkKindLabels[link]

/** What tells a block from the others of its type. */
export function blockSummary({ type, banners, collection, ...block }: BlockForm) {
  switch (type) {
    case 'banner': {
      const first = banners.at(0)
      if (!first) return m.website_no_banners()
      const title = first.title || m.website_untitled()
      return banners.length > 1
        ? m.website_banners_and_first({ count: counted(banners.length), title })
        : title
    }
    case 'collection':
      return collection?.title ?? m.website_first_collection()
    case 'categories':
      return block.categories
        ? m.website_some_categories({ count: counted(block.categories.length) })
        : m.website_all_categories()
    case 'products': {
      const from =
        block.source === 'collection'
          ? (collection?.title ?? m.website_no_target())
          : productSourceLabels[block.source]
      return block.title || from
    }
    case 'promises':
      return m.website_block_promises_summary()
    case 'picture':
    case 'text':
      return block.title || block.body || m.website_no_words()
    case 'article':
      // Only its first words fit there.
      return (
        wordsIn(block.html.slice(0, 1000)).slice(0, 100) ||
        (hasImage(block.html) ? m.image() : m.website_no_words())
      )
  }
}

/** The look as the website's preview gets it. */
export const toPreviewLook = ({
  logoImageId: logo,
  brandColor,
  groundColor,
  fonts,
}: WebsiteLook) => ({
  logo,
  brandColor,
  groundColor,
  fonts,
})

/** What the website gets to know of a link. */
const toPreviewLink = ({ link, target }: LinkForm) => ({
  // It leads nowhere yet: the button is there once something is chosen.
  link: pointsAtOne(link) && !target ? ('none' as const) : link,
  // Nobody can follow it in the preview, so any will do.
  slug: 'x',
})

/** The block as the website draws it. */
export function toPreviewBlock(block: BlockForm): PreviewBlock {
  const { id, type, source, look, count, collection, categories, banners, imageId, side } = block
  const body = block.body.trim()
  return {
    id,
    type,
    // Something to click on, until there are texts.
    title: block.title.trim() || (hasWords(type) && !body ? m.website_title() : ''),
    source,
    look,
    // As the API counts them: two photos of a collection, and three products in a band.
    count: type === 'collection' ? 2 : look === 'band' ? 3 : count,
    collectionId: collection?.id ?? null,
    // None at all means every one of them, which isn't what staff see in the list.
    categoryIds: categories?.length === 0 ? [0] : (categories?.map((one) => one.id) ?? []),
    banners: banners
      .filter((banner) => banner.visible)
      .map(({ layout, phoneImageId, ...banner }) => ({
        layout,
        imageId: banner.imageId ?? '',
        phoneImageId,
        title: banner.title.trim() || m.website_title(),
        body: banner.body.trim(),
        button: banner.button.trim(),
        ...toPreviewLink(banner),
      })),
    // The browser finds out how large it is.
    image: imageId === null ? null : { id: imageId, width: null, height: null },
    side,
    body,
    button: block.button.trim(),
    ...toPreviewLink(block),
    html: block.html,
    images: [],
  }
}

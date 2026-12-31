import { z } from 'zod'

import { halfDate, dateText } from '../../lib/date-text'
import { counted, fromLocalInput, today, toLocalInput } from '../../lib/format'
import { m } from '../../lib/text'
import { fontPairs, luminance, tooClose } from './look'
import type { Colors, FontPair } from './look'
import { blockTypes } from './preview'
import type { BlockType, LinkKind, PreviewBlock } from './preview'
import { isShortLink, videoOf } from './video'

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
  video: m.website_block_video(),
  questions: m.website_block_questions(),
  reviews: m.website_block_reviews(),
  countdown: m.website_block_countdown(),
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
  video: m.website_block_video_hint(),
  questions: m.website_block_questions_hint(),
  reviews: m.website_block_reviews_hint(),
  countdown: m.website_block_countdown_hint(),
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

/** A question with its answer, or a customer with what they say. */
const itemSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  body: z.string(),
  /** The rest is only of a review. */
  detail: z.string(),
  /** From 1 to 5 stars, or 0 for none. */
  rating: z.number().int(),
  imageId: z.string().nullable(),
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
  items: z.array(itemSchema),
  video: z.string(),
  /** Null only in a draft. */
  endsAt: z.string().nullable(),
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

/** The website's pages about the settings. One of the shop's own can take the place of each. */
const policies = ['', 'delivery', 'returns', 'payment', 'privacy', 'terms'] as const
export type PagePolicy = (typeof policies)[number]
export const pagePolicyLabels: Record<PagePolicy, string> = {
  '': m.website_policy_none(),
  delivery: m.website_policy_delivery(),
  returns: m.website_policy_returns(),
  payment: m.website_policy_payment(),
  privacy: m.website_policy_privacy(),
  terms: m.website_policy_terms(),
}

/** A page of the shop's own, such as about us. */
export const pageContentSchema = z.object({
  title: z.string(),
  handle: z.string(),
  description: z.string(),
  /** Whether it's above the blocks. */
  showTitle: z.boolean(),
  inFooter: z.boolean(),
  policy: z.enum(policies),
  blocks: z.array(blockSchema),
})
export type PageDetails = Omit<z.infer<typeof pageContentSchema>, 'blocks'>
export const pageFields = [
  'title',
  'handle',
  'description',
  'showTitle',
  'inFooter',
  'policy',
] as const satisfies Array<keyof PageDetails>

const scheduleSchema = z.object({
  startsAt: z.string(),
  /** Null: the version stays. */
  endsAt: z.string().nullable(),
  /** It has started. What waits is what customers see again afterwards. */
  running: z.boolean(),
  /** Nothing waits: the page is hidden again afterwards. */
  hides: z.boolean(),
  savedAt: z.string(),
  savedBy: z.string(),
})
/** When customers see another version, and for how long. */
export type Schedule = z.infer<typeof scheduleSchema>

/** When the page changes by itself. */
export const turnsAt = ({ running, endsAt, startsAt }: Schedule) =>
  running && endsAt ? endsAt : startsAt

/** It should have, a while ago. */
export const isLate = (schedule: Schedule) => Date.parse(turnsAt(schedule)) < Date.now() - 60_000

/** How long to wait before asking whether it has, in milliseconds. */
export const untilTurn = (schedule: Schedule | null | undefined) =>
  schedule
    ? Math.min(Math.max(Date.parse(turnsAt(schedule)) - Date.now() + 2000, 5000), 3_600_000)
    : false

const editedShape = {
  /** Null: customers see all of this. */
  draft: z.object({ savedAt: z.string(), savedBy: z.string() }).nullable(),
  /** Null: nothing is scheduled. */
  schedule: scheduleSchema.nullable(),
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
  policy: z.enum(policies),
  publishedAt: z.string().nullable(),
  /** There are changes that customers don't see. */
  draft: z.boolean(),
  schedule: scheduleSchema.nullable(),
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

/** Customers haven't seen the page yet, and what they'll see is all there is of it. */
export const onlyScheduled = ({ publishedAt, draft, schedule }: OwnPage) =>
  publishedAt === null && draft === null && schedule !== null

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
/** The API takes thirty of both, but more than a dozen reviews are more than anybody reads. */
export const MAX_QUESTIONS = 30
export const MAX_REVIEWS = 12
const MAX_BODY = 1000
const MAX_ANSWER = 2000
const MAX_REVIEW = 500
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

const itemFormSchema = z.object({
  /** Below 0 for one that was added here. */
  id: z.number(),
  title: z.string().trim().max(200),
  body: z
    .string()
    .trim()
    .max(MAX_ANSWER, m.enter_up_to_characters({ max: counted(MAX_ANSWER) })),
  detail: z.string().trim().max(100),
  rating: z.number(),
  imageId: z.string().nullable(),
})
export type ItemForm = z.input<typeof itemFormSchema>

/** What is wrong with a question or a review: they need other words for the same. */
function wrongItem(type: BlockType, { title, body }: ItemForm) {
  if (type === 'questions') {
    return {
      title: title ? undefined : m.website_enter_question(),
      body: body ? undefined : m.website_enter_answer(),
    }
  }
  return {
    title: title ? undefined : m.website_enter_customer(),
    body: body
      ? body.length > MAX_REVIEW
        ? m.enter_up_to_characters({ max: counted(MAX_REVIEW) })
        : undefined
      : m.website_enter_review(),
  }
}

const decoded = (text: string) =>
  new DOMParser().parseFromString(text, 'text/html').body.textContent
/** The words of a formatted text on one line, also of one that was cut off. */
const wordsIn = (html: string) =>
  decoded(html.replaceAll(/<[^>]*(>|$)/g, ' '))
    .replaceAll(/\s+/g, ' ')
    .trim()
/** The same with a line for each paragraph and cell. */
const linesIn = (html: string) =>
  decoded(html.replaceAll(/<\/?(strong|em|u|s|a)\b[^>]*>/g, '').replaceAll(/<[^>]*>/g, '\n'))
const hasImage = (html: string) => html.includes('<img ')

/** Whether the year of a time was typed wrong. */
export const isOdd = (time: string) =>
  time !== '' && time !== halfDate && (time < '2000' || time > '2100')

/** What is wrong with the link of a video, if there is one. */
export const wrongVideo = (video: string) =>
  video.trim() === '' || videoOf(video)
    ? undefined
    : isShortLink(video)
      ? m.website_short_video()
      : m.website_unknown_video()

/** The kinds of blocks that are a list of questions or reviews. */
export const hasItems = (type: BlockType) => type === 'questions' || type === 'reviews'

/** The kinds of blocks whose texts are all staff's own. */
const hasWords = (type: BlockType) => type === 'picture' || type === 'text' || type === 'countdown'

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
    html: z.string().max(MAX_HTML, m.website_article_too_long()),
    items: z.array(itemFormSchema),
    video: z.string().max(2000, m.website_unknown_video()),
    /** `YYYY-MM-DDTHH:mm` in the shop's time zone, or empty. */
    endsAt: dateText(),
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
  .refine(({ type, video }) => type !== 'video' || video.trim() !== '', {
    path: ['video'],
    error: m.website_enter_video(),
  })
  .refine(({ type, video }) => type !== 'video' || wrongVideo(video) === undefined, {
    path: ['video'],
    error: ({ input }) => wrongVideo((input as { video: string }).video),
  })
  .refine(({ type, endsAt }) => type !== 'countdown' || endsAt !== '', {
    path: ['endsAt'],
    error: m.website_choose_end(),
  })
  .refine(({ endsAt }) => !isOdd(endsAt), { path: ['endsAt'], error: m.website_check_year() })
  .refine(({ type, visible, items }) => !hasItems(type) || !visible || items.length > 0, {
    path: ['items'],
    error: ({ input }) =>
      (input as { type: BlockType }).type === 'questions'
        ? m.website_add_first_question()
        : m.website_add_first_review(),
  })
  .superRefine(({ type, items }, context) => {
    if (!hasItems(type)) return
    for (const [index, item] of items.entries()) {
      for (const [field, message] of Object.entries(wrongItem(type, item))) {
        if (message) context.addIssue({ code: 'custom', path: ['items', index, field], message })
      }
    }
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
  policy: z.enum(policies),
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
/** For a block, or a part of one, that the API has no id for. */
const newId = () => --added

const toBlockForm = ({
  collectionId,
  collectionTitle,
  categories,
  banners,
  items,
  endsAt,
  ...block
}: Block): BlockForm => ({
  ...withTarget(block),
  id: block.id || newId(),
  collection: toChosen(collectionId, collectionTitle),
  categories:
    categories.length > 0 ? categories.map(({ id, label }) => ({ id, title: label })) : null,
  banners: banners.map((banner) => ({ ...withTarget(banner), id: banner.id || newId() })),
  items: items.map((item) => ({ ...item, id: item.id || newId() })),
  endsAt: toLocalInput(endsAt),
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
const toBlockInput = ({
  collection,
  categories,
  banners,
  items,
  video,
  endsAt,
  ...block
}: BlockForm) => ({
  ...toWords(block),
  collectionId: collection?.id ?? null,
  categoryIds: categories?.map(({ id }) => id) ?? [],
  banners: banners.map((banner) => toWords(banner)),
  items: items.map(({ title, body, detail, ...item }) => ({
    ...item,
    title: title.trim(),
    body: body.trim(),
    detail: detail.trim(),
  })),
  // Without what sites add to it to follow people around.
  video: videoOf(video)?.url ?? video.trim(),
  endsAt: endsAt && endsAt !== halfDate ? fromLocalInput(endsAt).toISOString() : null,
})
/** What the API gets, whether it's finished or not. */
export const toInput = <T extends object>({ blocks, ...rest }: ContentForm<T>) =>
  ({ ...rest, blocks: blocks.map(toBlockInput) }) as unknown as ContentInput<T>
export type ContentInput<T> = T & { blocks: Array<ReturnType<typeof toBlockInput>> }

/** Something that has to be mended before customers can see the page. */
export interface Problem {
  /** The id of the block that it's in, or nothing for what isn't in one. */
  block?: number
  /** The id of the banner, question or review in it. */
  part?: number
  field: string
  message: string
  /** Not even a draft can be saved with it. */
  always: boolean
}

const problemsOf = <T>(form: ContentForm<T>, error: z.ZodError | undefined) =>
  (error?.issues ?? []).map(({ code, path, message }): Problem => {
    const [part, index, field, place, inside] = path
    const block = form.blocks[Number(index)] as BlockForm | undefined
    const always =
      code === 'too_big' ||
      code === 'invalid_format' ||
      // None at all would come back as all of them.
      field === 'categories' ||
      // What is typed of it would be gone, or the API refuses it.
      (field === 'endsAt' && block?.endsAt !== '')
    const problem = { message, always }
    if (part !== 'blocks' || !block) return { ...problem, field: String(part) }
    return inside === undefined
      ? { ...problem, block: block.id, field: String(field) }
      : {
          ...problem,
          block: block.id,
          part: block[field === 'items' ? 'items' : 'banners'][Number(place)].id,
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
export const newItem = (): ItemForm => ({
  id: newId(),
  title: '',
  body: '',
  detail: '',
  rating: 0,
  imageId: null,
})
/** The day so many days from now. */
export const dayIn = (days: number) => {
  const day = new Date(`${today()}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + days)
  return day.toISOString().slice(0, 10)
}
export const newBlock = (type: BlockType): BlockForm => ({
  id: newId(),
  type,
  visible: true,
  collection: null,
  title: type === 'questions' ? m.website_block_questions() : '',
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
  items: hasItems(type) ? [newItem()] : [],
  video: '',
  endsAt: type === 'countdown' ? `${dayIn(7)}T23:59` : '',
})
export const copyBlock = (block: BlockForm): BlockForm => ({
  ...block,
  id: newId(),
  banners: block.banners.map((banner) => ({ ...banner, id: newId() })),
  items: block.items.map((item) => ({ ...item, id: newId() })),
})

/** Without the ids of another page, or of the panel. */
export const asNew = <T extends { blocks: ContentInput<object>['blocks'] }>(input: T): T => ({
  ...input,
  blocks: input.blocks.map((block) => ({
    ...block,
    id: 0,
    banners: block.banners.map((banner) => ({ ...banner, id: 0 })),
    items: block.items.map((item) => ({ ...item, id: 0 })),
  })),
})

/** A copy has an address of its own, and doesn't take the place of the page that it's of. */
export const copyOfPage = (page: OwnPage) => {
  const { handle: _handle, ...input } = toInput(toForm<PageDetails>(page, pageFields))
  const title = m.website_copy_of({ name: page.title })
  return asNew({ ...input, title: title.slice(0, 100), inFooter: false, policy: '' as const })
}

/** Something in square brackets, which a template leaves for staff to fill in. */
export const blank = /\[[^[\]\n]+\]/g
export interface Blank {
  /** The block that it's in, and the banner or question there. None: the page's own details. */
  block?: number
  part?: number
  text: string
}
/** All that customers would see, from top to bottom. */
export const blanksOf = ({ title, description, blocks }: PageForm): Array<Blank> => {
  const inText = (text: string, at: Omit<Blank, 'text'> = {}) =>
    (text.match(blank) ?? []).map((found) => ({ ...at, text: found }))
  return [
    ...[title, description].flatMap((text) => inText(text)),
    ...blocks
      .filter(({ visible }) => visible)
      .flatMap(({ id, banners, items, ...block }) => [
        ...[block.title, block.body, block.button].flatMap((text) => inText(text, { block: id })),
        ...(block.html.includes('[') ? inText(linesIn(block.html), { block: id }) : []),
        ...[...banners.filter(({ visible }) => visible), ...items].flatMap(
          ({ id: part, title: name, body }) =>
            [name, body].flatMap((text) => inText(text, { block: id, part })),
        ),
      ]),
  ]
}

/** What a banner opens, in words. */
export const linkText = ({ link, target }: LinkForm) =>
  pointsAtOne(link)
    ? `${linkKindLabels[link]}: ${target?.title ?? m.website_no_target()}`
    : linkKindLabels[link]

/** Whether a countdown has ended: customers don't see it anymore. */
export const isOver = ({ type, endsAt }: BlockForm) =>
  type === 'countdown' &&
  endsAt !== '' &&
  endsAt !== halfDate &&
  fromLocalInput(endsAt).getTime() <= Date.now()

/** What tells a block from the others of its type. */
export function blockSummary({ type, banners, collection, items, ...block }: BlockForm) {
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
    case 'questions':
    case 'reviews': {
      // A page can have several of them, such as about delivery and about returns.
      if (block.title && block.title !== blockTypeLabels[type]) return block.title
      const count = counted(items.length)
      const first = items.at(0)?.title.trim()
      const all =
        type === 'questions' ? m.website_questions({ count }) : m.website_reviews({ count })
      return first ? `${all}: ${first}` : all
    }
    case 'video':
      return block.title || (videoOf(block.video)?.site ?? m.website_no_video())
    case 'countdown':
      return isOver({ type, banners, collection, items, ...block })
        ? m.website_countdown_over()
        : block.title || block.body || m.website_no_words()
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
  const endsAt = block.endsAt === halfDate ? null : toBlockInput(block).endsAt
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
    items: block.items.map(({ title, body: text, detail, rating, imageId: photo }) => ({
      title:
        title.trim() || (type === 'questions' ? m.website_question() : m.website_customer_name()),
      body: text.trim() || (type === 'questions' ? m.website_answer() : m.website_review_text()),
      detail: detail.trim(),
      rating,
      imageId: photo,
    })),
    video: block.video,
    endsAt,
    secondsLeft: endsAt ? Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now()) / 1000)) : 0,
  }
}

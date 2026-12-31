import type { Colors, FontPair } from './look'

/**
 * What the panel and the website tell each other while staff edit the home page or a page of
 * the shop's own. The panel shows the website's page for it in a frame, which draws whatever it's told.
 */

/** The website's page for this: `storefront/src/routes/xem-truoc.tsx`. */
export const previewPath = '/xem-truoc'

export const blockTypes = [
  'banner',
  'collection',
  'categories',
  'products',
  'picture',
  'text',
  'article',
  'video',
  'questions',
  'reviews',
  'countdown',
  'promises',
] as const
export type BlockType = (typeof blockTypes)[number]

export type LinkKind = 'none' | 'all' | 'newest' | 'category' | 'collection' | 'product' | 'page'

interface PreviewImage {
  id: string
  width: number | null
  height: number | null
}

/** A block as the website's API gives it, without its products: the website finds those itself. */
export interface PreviewBlock {
  id: number
  type: BlockType
  banners: Array<{
    layout: 'split' | 'picture'
    /** Empty until staff have chosen one. */
    imageId: string
    phoneImageId: string | null
    title: string
    body: string
    button: string
    link: LinkKind
    slug: string
  }>
  categoryIds: Array<number>
  collectionId: number | null
  title: string
  source: 'popular' | 'newest' | 'collection'
  look: 'grid' | 'band'
  count: number
  /** Of a picture with texts: null until staff have chosen one. Of a video: what covers it. */
  image: PreviewImage | null
  side: 'left' | 'right'
  body: string
  button: string
  link: LinkKind
  slug: string
  /** Of an article. */
  html: string | null
  /** The ones in it whose size is known. */
  images: Array<PreviewImage>
  /** Of questions and reviews. */
  items: Array<{
    title: string
    body: string
    detail: string
    rating: number
    imageId: string | null
  }> | null
  /** The address of one: see `video.ts`. */
  video: string
  /** Of a countdown, with how long that is from now. */
  endsAt: string | null
  secondsLeft: number
}

/** The panel sends all of this at every change. */
export interface ToPreview {
  from: 'panel'
  look: Colors & { logo: string | null; fonts: FontPair }
  /** Of a page that shows it above its blocks. */
  title: string | null
  /** Without the hidden ones. */
  blocks: Array<PreviewBlock>
  chosen: number | null
  /** What the mouse is over in the list. */
  over: number | null
  /** Which banner, question or review of the chosen block is being edited, from 0. -1: none. */
  slide: number
  /** Counts up when the frame should scroll to the chosen block. */
  scrolls: number
  /** How large the frame is shown: 1 is its real size. */
  scale: number
  /** Not for people who may only look, nor once there are as many as there can be. */
  canAdd: boolean
  /** Only to look at: nothing in it can be chosen. */
  still: boolean
  /** What only staff see, in their language. */
  texts: { names: Record<BlockType, string>; add: string; nothing: string; start: string }
}

export type FromPreview =
  /** It waits for the first `ToPreview`. */
  | { from: 'preview'; type: 'ready' }
  /** Someone clicked on a block, on the header with the logo, or on the title of the page. */
  | { from: 'preview'; type: 'choose'; block: number | 'look' | 'title' }
  /** They want to add one after this block, or the first one. */
  | { from: 'preview'; type: 'add'; after: number | null }
  | { from: 'preview'; type: 'key'; key: ShortcutKey }

export type ShortcutKey = 'undo' | 'redo' | 'save'

/** What a combination of keys does in the editor, wherever the focus is. */
export function shortcutOf(event: KeyboardEvent): ShortcutKey | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return undefined
  const key = event.key.toLowerCase()
  // With Shift, it strikes out what is selected in an article.
  if (key === 's') return event.shiftKey ? undefined : 'save'
  if (key === 'y' || (key === 'z' && event.shiftKey)) return 'redo'
  return key === 'z' ? 'undo' : undefined
}

import { z } from 'zod'

import { m } from '../../lib/text'
import { fontPairs, luminance, tooClose } from './look'
import type { Colors, FontPair } from './look'

export const bannerLayouts = ['split', 'picture'] as const
export type BannerLayout = (typeof bannerLayouts)[number]
export const bannerLayoutLabels: Record<BannerLayout, string> = {
  split: m.website_layout_split(),
  picture: m.website_layout_picture(),
}

export const linkKinds = ['all', 'newest', 'category', 'collection', 'product', 'none'] as const
export type LinkKind = (typeof linkKinds)[number]
export const linkKindLabels: Record<LinkKind, string> = {
  all: m.website_link_all(),
  newest: m.website_link_newest(),
  category: m.website_link_category(),
  collection: m.website_link_collection(),
  product: m.website_link_product(),
  none: m.website_link_none(),
}
/** Links to one of many, which has to be chosen too. */
export const pointsAtOne = (link: LinkKind) =>
  link === 'category' || link === 'collection' || link === 'product'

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

const bannerSchema = z.object({
  id: z.number().int(),
  visible: z.boolean(),
  layout: z.enum(bannerLayouts),
  imageId: z.string(),
  phoneImageId: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  button: z.string(),
  link: z.enum(linkKinds),
  /** Null once the category, collection or product is deleted. */
  linkId: z.number().int().nullable(),
  linkTitle: z.string(),
})

export const websiteSettingsSchema = z.object({
  logoImageId: z.string().nullable(),
  brandColor: z.string(),
  groundColor: z.string(),
  fonts: z.enum(fontPairs),
  banners: z.array(bannerSchema),
  /** Empty if the shop has no website yet. */
  webUrl: z.string(),
})
export type WebsiteSettings = z.infer<typeof websiteSettingsSchema>

/** As many as the API takes. */
export const MAX_BANNERS = 6

const bannerFormSchema = z
  .object({
    /** Below 0 until it's saved. */
    id: z.number(),
    visible: z.boolean(),
    layout: z.enum(bannerLayouts),
    imageId: z.string().nullable(),
    phoneImageId: z.string().nullable(),
    title: z.string().trim().min(1, m.website_enter_title()).max(100),
    body: z.string().trim().max(300),
    button: z.string().trim().max(40),
    link: z.enum(linkKinds),
    target: z.object({ id: z.number(), title: z.string() }).nullable(),
  })
  .refine(({ imageId }) => imageId !== null, { path: ['imageId'], error: m.website_add_image() })
  .refine(({ link, target }) => !pointsAtOne(link) || target !== null, {
    path: ['target'],
    error: m.website_choose_target(),
  })
  .transform(({ target, ...banner }) => ({
    ...banner,
    id: Math.max(banner.id, 0),
    linkId: pointsAtOne(banner.link) && target ? target.id : null,
  }))
export type BannerForm = z.input<typeof bannerFormSchema>

export const websiteFormSchema = z
  .object({
    logoImageId: z.string().nullable(),
    brandColor: z.string(),
    // The API refuses a darker one too.
    groundColor: z.string().refine((color) => luminance(color) >= 0.7, m.website_ground_too_dark()),
    fonts: z.enum(fontPairs),
    banners: z.array(bannerFormSchema),
  })
  .refine((colors) => !tooClose(colors), {
    path: ['brandColor'],
    error: m.website_brand_too_close(),
  })
export type WebsiteForm = z.input<typeof websiteFormSchema>
export type WebsiteInput = z.output<typeof websiteFormSchema>

export const toWebsiteForm = ({
  webUrl: _webUrl,
  banners,
  ...settings
}: WebsiteSettings): WebsiteForm => ({
  ...settings,
  banners: banners.map(({ linkId, linkTitle, ...banner }) => ({
    ...banner,
    target: linkId === null ? null : { id: linkId, title: linkTitle },
  })),
})

let added = 0
export const newBanner = (): BannerForm => ({
  id: --added,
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

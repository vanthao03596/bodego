import { z } from 'zod'

import { fontPairs } from '../../../src/features/website/look'
import { locales } from '../paraglide/runtime'

/** What the API answers. The Go side is in `api/internal/storefront`. */

const id = z.number().int()
const money = z.number().int()
const imageId = z.string().nullable()

const swatch = z.object({
  /** The same in every language, for addresses and to find variants. Customers read the label. */
  name: z.string(),
  label: z.string(),
  hex: z.string().nullable(),
  hex2: z.string().nullable(),
})
export type Swatch = z.infer<typeof swatch>

/** A color that a product in a list comes in. */
const productColor = swatch.extend({ imageId, nextImageId: imageId, soldOut: z.boolean() })
export type Color = z.infer<typeof productColor>

/** An image with its size in pixels, if that's known. */
const picture = z.object({
  id: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
})

/** Where something leads. The slug is empty for the first three. */
const link = {
  link: z
    .enum(['none', 'all', 'newest', 'category', 'collection', 'product', 'page'])
    // One that this website doesn't have yet: the API is always replaced first.
    .catch('none'),
  slug: z.string(),
}

const place = z.object({ id, slug: z.string(), title: z.string(), imageId })
export type Place = z.infer<typeof place>

export const bannerSchema = z.object({
  /** The texts are beside the image, or in it already: then the title says what it shows. */
  layout: z.enum(['split', 'picture']),
  imageId: z.string(),
  /** For phones, if that's another one. */
  phoneImageId: imageId,
  title: z.string(),
  body: z.string(),
  /** Empty: `home_banner_button`. */
  button: z.string(),
  ...link,
})
export type Banner = z.infer<typeof bannerSchema>

/** It ends up in a stylesheet, so nothing else gets through. */
const color = z.string().regex(/^#[0-9a-f]{6}$/)

/** What staff chose in the panel: see `look.ts`. */
export const lookSchema = z.object({
  /** Null: the shop's name in letters. */
  logo: picture.nullable(),
  brandColor: color,
  groundColor: color,
  fonts: z.enum(fontPairs),
})
export type Look = z.infer<typeof lookSchema>

const card = z.object({
  id,
  handle: z.string(),
  title: z.string(),
  price: money,
  compareAtPrice: money.nullable(),
  ranges: z.boolean(),
  imageId,
  nextImageId: imageId,
  imageAlt: z.string(),
  /** What the colors are the values of. As photos, they can also be patterns or models. */
  colorOption: z.object({ label: z.string(), display: z.enum(['color', 'image']) }).nullable(),
  colors: z.array(productColor),
  soldOut: z.boolean(),
  /** How many there are, for the skeleton of its page. */
  photos: z.number(),
  options: z.number(),
  /** How many customers said something about it, and their stars on average. */
  reviewCount: z.number(),
  rating: z.number(),
})
export type Card = z.infer<typeof card>

/** What a block shows of the products it's about. */
const shelf = z.object({
  /** The collection, if they are from one that has any on sale. */
  place: place.nullable(),
  /** How many there are, also the ones that aren't shown. */
  total: z.number(),
  /** What the cheapest of all costs. */
  from: money.nullable(),
  items: z.array(card),
})
export type Shelf = z.infer<typeof shelf>

/** A question, or what a customer says. */
const itemSchema = z.object({
  /** The question, or the customer's name. */
  title: z.string(),
  /** The answer, or what the customer says. */
  body: z.string(),
  /** Of a review, such as what they bought. */
  detail: z.string(),
  /** Of a review: how many of five stars, or 0 for none. */
  rating: z.number(),
  imageId,
})
export type Item = z.infer<typeof itemSchema>

/** A part of the home page, or of a page of the shop's own. Which of its fields count depends on its type: see `components/home.tsx`. */
export const blockSchema = z.object({
  id,
  type: z.enum([
    'banner',
    'collection',
    'categories',
    'products',
    'promises',
    'picture',
    'text',
    'article',
    'questions',
    'video',
    'reviews',
    'countdown',
  ]),
  banners: z.array(bannerSchema),
  /** The ones to show. None: all of them. */
  categoryIds: z.array(id),
  /** Of a block about a collection, null is the shop's first one. */
  collectionId: id.nullable(),
  /** Of products, empty: `home_popular` and such. */
  title: z.string(),
  source: z.enum(['popular', 'newest', 'collection']),
  /** Rows of cards, or three of them on the brand's color. */
  look: z.enum(['grid', 'band']),
  /** How many products there can be. */
  count: z.number(),
  /**
   * Of a picture with texts, on this side of them: null only while staff are choosing it. Of a
   * video, what covers it until it plays: null for its own picture.
   */
  image: picture.nullable(),
  side: z.enum(['left', 'right']),
  body: z.string(),
  /** Empty: `home_banner_button`. */
  button: z.string(),
  ...link,
  /** Of an article, safe to show. Null until it's known, like the shelf: it can be long. */
  html: z.string().nullable(),
  /** The images in it. */
  images: z.array(picture),
  /** Of questions and reviews. Null until they are known, like an article. */
  items: z.array(itemSchema).nullable(),
  /** Its address: see `src/features/website/video.ts` of the panel. */
  video: z.string(),
  /** Of a countdown, and how long that was when the API answered. */
  endsAt: z.string().nullable(),
  secondsLeft: z.number(),
  /** Null until it's known: only the page's own answer has it. */
  shelf: shelf.nullable(),
})
export type Block = z.infer<typeof blockSchema>

/** Without the kinds that this website doesn't have yet: the API is always replaced first. */
export const blocksSchema = z.preprocess(
  (blocks) =>
    Array.isArray(blocks)
      ? blocks.filter((block) => blockSchema.shape.type.safeParse(block?.type).success)
      : blocks,
  z.array(blockSchema),
)

export const homeSchema = z.object({ blocks: blocksSchema })

const pageLink = z.object({ handle: z.string(), title: z.string() })
export const pageLinksSchema = z.array(
  // The page of this website that it takes the place of, see `policies.ts`.
  pageLink.extend({ policy: z.enum(['', 'delivery', 'returns', 'payment', 'privacy', 'terms']) }),
)
export type PageLink = z.infer<typeof pageLinksSchema>[number]

/** A page of the shop's own, such as about us. */
export const pageSchema = pageLink.extend({
  /** For search engines, and where people share it. */
  description: z.string(),
  /** Above the blocks. */
  showTitle: z.boolean(),
  blocks: blocksSchema,
})
export type Page = z.infer<typeof pageSchema>

export const panelSchema = z.object({ url: z.string() })

export const shopSchema = z.object({
  /** ISO 3166-1. It delivers there, and phone numbers without a country code are from there. */
  country: z.string(),
  /** Of the emails, and of the pages without a language in their address: see `language.ts`. */
  language: z.enum(locales),
  /** Writes numbers as the shop's country does, whatever the language. */
  locale: z.string(),
  currency: z.string(),
  /** How many decimals its amounts have. The API counts in the smallest unit: see `useMoney`. */
  currencyDigits: z.number(),
  /** What the shop calls its tax, such as VAT. */
  taxName: z.string(),
  /** Whether the prices include it. */
  taxIncluded: z.boolean(),
  /** Whether it's added to them at checkout. Neither: there is none. */
  taxAdded: z.boolean(),
  /** An IANA name. Every time is shown in it, wherever the customer is: see `useDates`. */
  timezone: z.string(),
  dateFormat: z.enum(['dd/MM/yyyy', 'MM/dd/yyyy', 'dd.MM.yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd']),
  timeFormat: z.enum(['24h', '12h']),
  /** How customers can pay. None if they can't order now. */
  paymentMethods: z.array(z.enum(['cod', 'bank_transfer', 'online'])),
  /** Minutes to pay in advance before the order is cancelled. 0 if it never is. */
  payWithin: z.number(),
  /** Whole days to return something after getting it. 0 if the shop promises nothing. */
  returnDays: z.number(),
  /** Whether customers can ask for that on the page of their order. */
  returnsOnline: z.boolean(),
  /** Whether customers who leave an email address hear about their order there. */
  emails: z.boolean(),
  categories: z.array(place),
  collections: z.array(place),
  deliveries: z.array(
    z.object({
      name: z.string(),
      price: money,
      freeFrom: money.nullable(),
      minDays: z.number().nullable(),
      maxDays: z.number().nullable(),
    }),
  ),
  look: lookSchema,
  /** The home page without its products, to have something to show meanwhile. */
  home: blocksSchema,
  /** Of the shop's own, the ones for the footer. */
  pages: pageLinksSchema,
})
export type Shop = z.infer<typeof shopSchema>

/** What a list can be filtered by. */
export const facetsSchema = z.array(
  z.object({
    /** As of a swatch. */
    name: z.string(),
    label: z.string(),
    /** It describes the products, and isn't chosen when buying. */
    spec: z.boolean(),
    /** Choosing one of its values can leave products out. */
    useful: z.boolean(),
    display: z.enum(['buttons', 'color', 'image', 'boolean']),
    values: z.array(swatch),
  }),
)
export type Facet = z.infer<typeof facetsSchema>[number]

export const listingSchema = z.object({
  title: z.string(),
  items: z.array(card),
  total: z.number(),
  pageCount: z.number(),
})
export type Listing = z.infer<typeof listingSchema> & { facets: Array<Facet> }

export const handlesSchema = z.array(z.string())

const fit = z.enum(['', 'tight', 'right', 'loose'])
export type Fit = z.infer<typeof fit>
export type ReviewPhoto = z.infer<typeof picture>

const review = z.object({
  id,
  rating: z.number(),
  /** Empty when they didn't say. */
  fit,
  /** With line breaks. Empty when they only gave stars. */
  body: z.string(),
  author: z.string(),
  /** What they bought. */
  variants: z.array(z.string()),
  photos: z.array(picture),
  /** What the shop says to it. */
  reply: z.string(),
  at: z.string(),
})
export type Review = z.infer<typeof review>

/** `low` is three stars and fewer. */
export const reviewFilters = z.enum(['all', 'photos', '5', '4', 'low'])
export type ReviewFilter = z.infer<typeof reviewFilters>

export const reviewPageSchema = z.object({ items: z.array(review), total: z.number() })

export const productSchema = z.object({
  id,
  handle: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.string().nullable(),
  categorySlug: z.string().nullable(),
  images: z.array(z.object({ id: z.string(), alt: z.string() })),
  options: z.array(
    z.object({
      /** As of a swatch. */
      name: z.string(),
      label: z.string(),
      display: z.enum(['buttons', 'dropdown', 'color', 'image']),
      values: z.array(swatch),
    }),
  ),
  variants: z.array(
    z.object({
      id,
      /** Their names, in the order of the options. */
      optionValues: z.array(z.string()),
      price: money,
      compareAtPrice: money.nullable(),
      /** Of the product's images, the ones of this variant. */
      imageIds: z.array(z.string()),
      available: z.number(),
    }),
  ),
  /** The table of specs, in groups. What isn't in the template of the category has no name. */
  specs: z.array(
    z.object({
      name: z.string(),
      specs: z.array(
        z.object({
          name: z.string(),
          highlight: z.boolean(),
          values: z.array(z.string()),
          number: z.number().nullable(),
          unit: z.string().nullable(),
          yes: z.boolean().nullable(),
        }),
      ),
    }),
  ),
  related: z.array(card),
  /** What customers who bought it say, as far as the shop has read it. */
  reviews: z.object({
    count: z.number(),
    average: z.number(),
    /** How many gave one star, two, and so on. */
    stars: z.array(z.number()).length(5),
    tight: z.number(),
    right: z.number(),
    loose: z.number(),
    /** How many have photos. */
    photos: z.number(),
    /** The newest of them. */
    items: z.array(review),
  }),
})
export type Product = z.infer<typeof productSchema>
export type SpecGroup = Product['specs'][number]
export type Spec = SpecGroup['specs'][number]
export type Variant = Product['variants'][number]

export const cartSchema = z.object({
  id: z.string(),
  lines: z.array(
    z.object({
      id,
      variantId: id,
      handle: z.string(),
      title: z.string(),
      variantTitle: z.string(),
      imageId,
      quantity: z.number(),
      available: z.number(),
      unitPrice: money,
      discount: money,
    }),
  ),
  codes: z.array(z.string()),
  shipping: z.array(
    z.object({
      id,
      name: z.string(),
      price: money,
      minDays: z.number().nullable(),
      maxDays: z.number().nullable(),
    }),
  ),
  shippingId: id,
  needsShipping: z.boolean(),
  details: z.object({
    name: z.string(),
    phone: z.string(),
    email: z.string(),
    address1: z.string(),
    address2: z.string(),
    ward: z.string(),
    city: z.string(),
    state: z.string(),
    postcode: z.string(),
    note: z.string(),
  }),
  /** What can't be right in details that were just sent. Those parts aren't in the cart. */
  problems: z.array(z.object({ field: z.string(), message: z.string() })),
  count: z.number(),
  subtotal: money,
  discountTotal: money,
  shippingTotal: money,
  taxTotal: money,
  /** The tax is part of the prices, and not added to them. */
  taxIncluded: z.boolean(),
  total: money,
  /** The chosen way to deliver is free from this much. Null if it never is. */
  freeFrom: money.nullable(),
  inStock: z.boolean(),
  notice: z.string(),
})
export type Cart = z.infer<typeof cartSchema>
export type CartLine = Cart['lines'][number]

const returnedItem = z.object({
  title: z.string(),
  variantTitle: z.string(),
  quantity: z.number(),
})

/** Which of the order's lines are in a part of it, counted from 0. */
const parcelItems = z.array(z.object({ line: z.number(), quantity: z.number() }))

export const orderSchema = z.object({
  number: z.string(),
  placedAt: z.string(),
  cancelledAt: z.string().nullable(),
  paymentMethod: z.string(),
  paid: z.boolean(),
  due: money,
  /** Where to send that by bank transfer. */
  transfer: z
    .object({
      /** For the code to scan. Empty where there are none: then `guide` says it all. */
      bankBin: z.string(),
      bankName: z.string(),
      account: z.string(),
      holder: z.string(),
      guide: z.string(),
    })
    .nullable(),
  /** Whether it can be paid online now. */
  payOnline: z.boolean(),
  /** It was, and the customer's bank still has to confirm. */
  processing: z.boolean(),
  /** The order is cancelled if it isn't paid by then. Null if it won't be. */
  payBy: z.string().nullable(),
  /** Where the customer hears about the order. Empty if nowhere. */
  email: z.string(),
  address: z.object({
    name: z.string(),
    phone: z.string(),
    /** The way they're written in its country. */
    lines: z.array(z.string()),
    /** Only if it isn't the shop's. */
    country: z.string(),
  }),
  lines: z.array(
    z.object({
      title: z.string(),
      variantTitle: z.string(),
      quantity: z.number(),
      /** How many of them came back, and how many were taken off before they were sent. */
      returned: z.number(),
      removed: z.number(),
      unitPrice: money,
      imageId,
    }),
  ),
  parcels: z.array(
    z.object({
      /** As on its packing slip. 0 for what needed no shipping and went with the others. */
      number: z.number(),
      carrier: z.string(),
      trackingNumber: z.string(),
      /** Where the carrier says how far it is. Empty when there's no such page. */
      trackingUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ })]),
      status: z.enum(['in_transit', 'delivered', 'refused']),
      sentAt: z.string(),
      changedAt: z.string().nullable(),
      items: parcelItems,
      /** What they pay when it arrives. */
      due: money,
    }),
  ),
  /** Null if nothing is, and before the first parcel. */
  toSend: z.object({ items: parcelItems, due: money }).nullable(),
  /** Everything is on its way, apart from what they get in exchange. */
  shipped: z.boolean(),
  shippingName: z.string(),
  minDays: z.number().nullable(),
  maxDays: z.number().nullable(),
  subtotal: money,
  discountTotal: money,
  shippingTotal: money,
  taxTotal: money,
  /** The tax is part of the prices, and not added to them. */
  taxIncluded: z.boolean(),
  total: money,
  /** What's left of the total after returns, exchanges and what was taken off. */
  currentTotal: money,
  /** The first moment too late to ask for a return. Null if there's nothing to ask for. */
  returnUntil: z.string().nullable(),
  /** What the customer can still ask to return. */
  returnable: z.array(
    z.object({
      parcelId: id,
      lineId: id,
      title: z.string(),
      variantTitle: z.string(),
      imageId,
      quantity: z.number(),
      /** What they can have instead of their money. */
      swaps: z.array(
        z.object({
          variantId: id,
          /** Empty for a product without options. */
          title: z.string(),
          /** The one they have, for when something is wrong with it. */
          same: z.boolean(),
          soldOut: z.boolean(),
          /** How many there are. Null when there's no limit. */
          left: z.number().nullable(),
          /** What it costs more. Below zero it costs less. */
          difference: money,
        }),
      ),
    }),
  ),
  returns: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['requested', 'open', 'closed', 'declined']),
      at: z.string(),
      declineReason: z.string(),
      shippingFee: money,
      items: z.array(returnedItem),
      exchange: z.array(returnedItem),
      /** What they get instead is part of the order now. */
      exchangeSent: z.boolean(),
    }),
  ),
  /** What has arrived, for the customer to say something about. */
  reviewable: z.array(
    z.object({
      productId: id,
      title: z.string(),
      variants: z.array(z.string()),
      imageId,
      /** Whether it comes in sizes to wear. */
      askFit: z.boolean(),
      review: z
        .object({
          rating: z.number(),
          fit,
          body: z.string(),
          author: z.string(),
          photos: z.array(picture),
          status: z.enum(['waiting', 'published', 'declined']),
          /** Why it was declined. */
          reason: z.enum(['', 'spam', 'rude', 'obscene', 'private', 'illegal']),
          reply: z.string(),
        })
        .nullable(),
    }),
  ),
  /** What to call them on the website, if they agree. */
  reviewAs: z.string(),
})
export type Order = z.infer<typeof orderSchema>
export type Returnable = Order['returnable'][number]
export type OrderReturn = Order['returns'][number]
export type Reviewable = Order['reviewable'][number]
export type OwnReview = NonNullable<Reviewable['review']>

/** What someone knows about an order that isn't in their browser. */
export const lookupSchema = z.object({
  number: z.string().min(1).max(20),
  phone: z.string().min(1).max(30),
})
/** How a customer gets to an order: by the cart that it was, or by looking it up. */
export const orderKeySchema = z.union([z.object({ id: z.uuid() }), lookupSchema])
export type OrderKey = z.infer<typeof orderKeySchema>

export const reviewLimits = { body: 2000, author: 50, photos: 5 }

/** What a customer says about something that they bought. The API checks it again. */
export const reviewRequestSchema = z.object({
  productId: id,
  rating: z.number().int().min(1).max(5),
  fit,
  body: z.string().max(reviewLimits.body),
  author: z.string().max(reviewLimits.author),
  photoIds: z.array(z.uuid()).max(reviewLimits.photos),
})

export const returnReasons = [
  'too_small',
  'too_large',
  'changed_mind',
  'not_as_described',
  'wrong_item',
  'defective',
  'other',
] as const
export type ReturnReason = (typeof returnReasons)[number]

/** What a customer asks to send back. The API checks it again. */
export const returnRequestSchema = z.object({
  /** The same one when it's sent again after the answer got lost. */
  key: z.uuid(),
  items: z
    .array(
      z.object({
        parcelId: id,
        lineId: id,
        quantity: z.number().int().min(1),
        reason: z.enum(returnReasons),
        note: z.string().max(500),
        /** What they want instead. 0: their money. */
        variantId: z.number().int().min(0),
      }),
    )
    .min(1)
    .max(100),
})
export type ReturnRequest = z.infer<typeof returnRequestSchema>

/** What a form sends when the customer orders. The API checks it again. */
export const detailsSchema = z.object({
  name: z.string().max(150),
  phone: z.string().max(30),
  /** Empty if they don't want to hear about the order. */
  email: z.string().max(200),
  address1: z.string().max(300),
  address2: z.string().max(100),
  ward: z.string().max(100),
  city: z.string().max(100),
  state: z.string().max(100),
  postcode: z.string().max(20),
  note: z.string().max(1000),
  shippingId: z.number().int().min(0),
})
export type Details = z.infer<typeof detailsSchema>

/** What an address has in the shop's country. */
export const addressFormSchema = z.object({
  country: z.string(),
  rules: z.object({
    /** Its parts in the order people write them: `{address1}\n{city}, {state} {postcode}`. */
    format: z.string(),
    /** The parts that every address has, besides the street. */
    required: z.array(z.string()),
    /** What a part is called there, such as `province` for the state. */
    labels: z.record(z.string(), z.string()).default({}),
    postcode: z.object({ pattern: z.string(), example: z.string() }).optional(),
    /** What is stored, and another name if there is one: `['CA', 'California']`. */
    states: z.array(z.array(z.string())).default([]),
  }),
})
export type AddressForm = z.infer<typeof addressFormSchema>

/** An answer that a customer can run into: it says what to do, next to the field it is about. */
export interface Refusal {
  ok: false
  status: number
  message: string
  field?: string
}
export type Result<T> = { ok: true; value: T } | Refusal

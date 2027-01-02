import { z } from 'zod'

import { m } from '../../lib/text'

export const reviewStatuses = ['waiting', 'published', 'declined'] as const
export type ReviewStatus = (typeof reviewStatuses)[number]
export const reviewStatusLabels: Record<ReviewStatus, string> = {
  waiting: m.reviews_waiting(),
  published: m.reviews_published(),
  declined: m.reviews_declined(),
}

/** Few stars aren't one: the law only lets shops leave out what breaks it. */
export const declineReasons = ['spam', 'rude', 'obscene', 'private', 'illegal'] as const
export type DeclineReason = (typeof declineReasons)[number]
export const declineReasonLabels: Record<DeclineReason, string> = {
  spam: m.reviews_reason_spam(),
  rude: m.reviews_reason_rude(),
  obscene: m.reviews_reason_obscene(),
  private: m.reviews_reason_private(),
  illegal: m.reviews_reason_illegal(),
}

const fits = ['tight', 'right', 'loose'] as const
export const fitLabels: Record<(typeof fits)[number], string> = {
  tight: m.reviews_fit_tight(),
  right: m.reviews_fit_right(),
  loose: m.reviews_fit_loose(),
}

/** What a customer says about a product that they bought. */
export const reviewSchema = z.object({
  id: z.number().int(),
  productId: z.number().int(),
  /** Of the product, like `imageId`. */
  title: z.string(),
  imageId: z.string().nullable(),
  /** The ones they bought. Empty for a product without options. */
  variants: z.array(z.string()),
  orderId: z.number().int(),
  orderNumber: z.string(),
  rating: z.number().int(),
  /** Empty when they didn't say. */
  fit: z.enum(['', ...fits]),
  body: z.string(),
  /** What they want to be called on the website. Can be empty. */
  author: z.string(),
  photos: z.array(z.object({ id: z.string() })),
  status: z.enum(reviewStatuses),
  /** Why it was declined. */
  reason: z.enum(['', ...declineReasons]),
  /** What the shop says to it, below it on the website. */
  reply: z.string(),
  /** When the customer last changed it. */
  writtenAt: z.string(),
})
export type Review = z.infer<typeof reviewSchema>

export const reviewCountsSchema = z.object({ waiting: z.number() })

export const authorOf = ({ author }: Review) => author || m.reviews_no_name()

export const replySchema = z.object({ reply: z.string().trim().max(1000) })

import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { z } from 'zod'

import {
  lookupSchema,
  orderKeySchema,
  orderSchema,
  returnRequestSchema,
  reviewRequestSchema,
} from '../lib/shop'
import type { OrderKey } from '../lib/shop'
import { transferCode } from '../lib/vietqr'
import { shopLanguage } from '../lib/language'
import { m } from '../paraglide/messages'
import { ApiError, api, attempt, orNotFound } from '../server/api.server'

/** The order that a cart became, and how to pay for it by bank transfer. */
export const getOrder = createServerFn()
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    // A link that lost a letter on the way.
    if (!z.uuid().safeParse(data.id).success) throw notFound()
    setResponseHeader('cache-control', 'private, no-store')
    const order = await orNotFound(api(`/carts/${data.id}/order`, orderSchema))
    const { transfer: to, due: amount } = order
    if (!to) return { order }
    // Banks drop signs like #.
    // In the shop's language, as in its emails: staff look for it on the bank statement. The API finds the order
    // by it when the transfer arrives (`orderCode` in api/internal/payment/transfers.go).
    const number = order.number.replaceAll(/\W/g, '')
    const note = m.transfer_reference({ number }, { locale: shopLanguage() })
    const code = to.bankBin && transferCode({ ...to, bin: to.bankBin, amount, note })
    return { order, transfer: { ...to, amount, note, code } }
  })

/** The address of the page where someone pays online for the order that a cart became. */
export const openPayment = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.uuid() }))
  .handler(({ data: { id } }) =>
    attempt(async () => {
      const page = z.object({ url: z.url({ protocol: /^https?$/ }) })
      return (await api(`/carts/${id}/order/payment`, page, { method: 'POST' })).url
    }),
  )

export const findOrder = createServerFn({ method: 'POST' })
  .validator(lookupSchema)
  .handler(({ data }) =>
    attempt(() =>
      api('/orders/lookup', orderSchema, { method: 'POST', body: data, visitor: true }),
    ),
  )

/** Asks to return or exchange something of the order that a cart became. */
export const askReturn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.uuid(), request: returnRequestSchema }))
  .handler(({ data: { id, request } }) =>
    attempt(() =>
      api(`/carts/${id}/order/returns`, orderSchema, { method: 'POST', body: request }),
    ),
  )

/** The same for an order that was looked up. */
export const askReturnOfFound = createServerFn({ method: 'POST' })
  .validator(lookupSchema.extend({ request: returnRequestSchema }))
  .handler(({ data: { request, ...lookup } }) =>
    attempt(() =>
      api('/orders/lookup/returns', orderSchema, {
        method: 'POST',
        body: { ...lookup, ...request },
        visitor: true,
      }),
    ),
  )

/** Sends something about an order, however the customer got to it. */
const tell = <T>(by: OrderKey, what: string, body: object, schema: z.ZodType<T>) =>
  'id' in by
    ? api(`/carts/${by.id}/order/${what}`, schema, { method: 'POST', body })
    : api(`/orders/lookup/${what}`, schema, {
        method: 'POST',
        body: { ...by, ...body },
        visitor: true,
      })

/** Says what the customer thinks of something that arrived, in place of what they said before. */
export const sendReview = createServerFn({ method: 'POST' })
  .validator(z.object({ by: orderKeySchema, review: reviewRequestSchema }))
  .handler(({ data: { by, review } }) => attempt(() => tell(by, 'reviews', review, orderSchema)))

/** What the browser makes of a photo is far smaller: see `lib/shrink.ts`. */
const MOST_BYTES = 4 * 1024 * 1024

/** Hands over a photo for a review. Nobody sees it before the review is published. */
export const addReviewPhoto = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    const form = z.instanceof(FormData).parse(data)
    return {
      by: orderKeySchema.parse(JSON.parse(z.string().parse(form.get('by')))),
      photo: z.instanceof(Blob).parse(form.get('photo')),
    }
  })
  .handler(({ data: { by, photo } }) =>
    attempt(async () => {
      if (photo.size > MOST_BYTES) throw new ApiError(422, m.review_photo_unreadable())
      const file = Buffer.from(await photo.arrayBuffer()).toString('base64')
      return tell(by, 'photos', { photo: file }, z.object({ id: z.string() }))
    }),
  )

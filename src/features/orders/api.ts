import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import type { addressFormSchema } from '../customers/model'
import { orderRowSchema, orderSchema, quoteSchema } from './model'
import type { CancelReason, Gateway, Order, OrderRow, ReturnReason } from './model'

export const ordersResource = createResource<Order, never, never, OrderRow>({
  key: 'orders',
  path: '/orders',
  schema: orderSchema,
  row: orderRowSchema,
})

/**
 * Money and stock must not move twice. A dialog makes one key when it opens;
 * sending it again (a double click, a retry after a lost answer) changes nothing.
 */
interface Once {
  key: string
}
interface Unshipped {
  fulfillmentOrderLineId: number
  quantity: number
}

const { action } = ordersResource
export const orderActions = {
  pay: (id: number) => action<Once & { amount: number; gateway: Gateway }>(id, 'payments'),
  ship: (id: number) =>
    action<
      Once & {
        fulfillmentOrderId: number
        items: Array<Unshipped>
        carrier: string
        trackingNumber: string
      }
    >(id, 'fulfillments'),
  removeItems: (id: number) =>
    action<Once & { items: Array<Unshipped>; restock: boolean; reason: CancelReason }>(
      id,
      'removals',
    ),
  cancel: (id: number) => action<{ reason: CancelReason; restock: boolean }>(id, 'cancel'),
  startReturn: (id: number) =>
    action<
      Once & {
        items: Array<
          Unshipped & {
            fulfillmentId: number
            reason: ReturnReason
            note: string
            restockingFee: number
          }
        >
        shippingFee: number
      }
    >(id, 'returns'),
  receive: (id: number, returnId: number) =>
    action<
      Once & {
        locationId: number
        items: Array<{ returnLineId: number; quantity: number; restock: boolean }>
      }
    >(id, `returns/${returnId}/receipts`),
  closeReturn: (id: number, returnId: number) => action(id, `returns/${returnId}/close`),
  refund: (id: number) =>
    action<Once & { amount: number; keepOwing: boolean; reason: string }>(id, 'refunds'),
  archive: (id: number) => action<{ archived: boolean }>(id, 'archive'),
}

/** Which gateway takes online payments. No name: the shop has none. */
export const gatewayQuery = queryOptions({
  queryKey: ['payment-gateway'],
  queryFn: ({ signal }) => http.get('/payment-gateway', z.object({ name: z.string() }), { signal }),
  staleTime: Infinity, // A setting of the server.
})

/** An order always has the same link. */
export const makePaymentLink = (id: number) =>
  mutationOptions({
    mutationFn: () => http.post(`/orders/${id}/payment-link`, z.object({ url: z.string() })),
  })

/** An order that staff are entering. It's stored under an id made by the page. */
export interface Draft {
  customerId: number | null
  email: string
  phone: string
  address: z.output<typeof addressFormSchema> | null
  lines: Array<{ variantId: number; quantity: number }>
  codes: Array<string>
  shippingMethodId: number | null
  paymentMethod: Gateway
  note: string
}

const saveDraft = (id: string, body: Draft, signal?: AbortSignal) =>
  http.put(`/draft-orders/${id}`, quoteSchema, { body, signal })

/** Saves the draft and gets its price. A query, because the page only shows the answer. */
export const draftQuote = (id: string, draft: Draft) =>
  queryOptions({
    queryKey: ['draft-order', id, draft],
    queryFn: ({ signal }) => saveDraft(id, draft, signal),
    // Prices and stock can change while someone is on the phone.
    staleTime: 0,
    gcTime: 60_000,
  })

export const placeDraft = (id: string) =>
  mutationOptions({
    // Saved once more first, so that what's ordered is exactly what's on screen,
    // even when an earlier save is still on its way. The API refuses if the total
    // turned out different.
    mutationFn: async ({ draft, total }: { draft: Draft; total: number }) => {
      await saveDraft(id, draft)
      return http.post(`/draft-orders/${id}/place`, orderSchema, { body: { total } })
    },
    onMutate: (_variables, { client }) => client.cancelQueries({ queryKey: ['draft-order', id] }),
    onSuccess: (order, _variables, _onMutateResult, { client }) =>
      ordersResource.saved(client, order),
  })

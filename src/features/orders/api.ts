import { mutationOptions, queryOptions, useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { ApiError } from '../../lib/api/errors'
import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import { readable } from '../../lib/format'
import { m } from '../../lib/text'
import type { Language } from '../../lib/text'
import type { addressFormSchema } from '../customers/model'
import {
  batchSchema,
  gatewayLabels,
  orderCountsSchema,
  orderRowSchema,
  orderSchema,
  orderStaffSchema,
  quoteSchema,
  savedDraftRowSchema,
  savedDraftSchema,
  settlementSchema,
} from './model'
import type {
  CancelReason,
  DeliveryStatus,
  Gateway,
  ManualDiscount,
  Order,
  OrderRow,
  ReturnReason,
  SavedDraft,
  SavedDraftRow,
} from './model'

type AddressInput = z.output<typeof addressFormSchema>

/** What can be corrected on a placed order. */
interface OrderDetails {
  email: string
  phone: string
  language: Language
  note: string
  shippingAddress: AddressInput
  billingAddress: AddressInput
}

export const ordersResource = createResource<Order, never, Partial<OrderDetails>, OrderRow>({
  key: 'orders',
  path: '/orders',
  schema: orderSchema,
  row: orderRowSchema,
})

/** The most orders that the API reads in one request, and how many requests go out at once. */
const DETAILS_SIZE = 25
const DETAILS_AT_ONCE = 4

const getDetails = async (ids: ReadonlyArray<number>) => {
  const schema = z.object({ items: z.array(orderSchema) })
  return (await http.get('/orders/details', schema, { query: { ids } })).items
}

/** Everything about these orders, in the same order. Fails when one of them can't be read. */
export async function getOrders(ids: ReadonlyArray<number>) {
  // The API reads the orders of a request one after another, so a few are spread out too.
  const size = Math.min(DETAILS_SIZE, Math.ceil(ids.length / DETAILS_AT_ONCE))
  const parts: Array<ReadonlyArray<number>> = []
  for (let start = 0; start < ids.length; start += size) parts.push(ids.slice(start, start + size))
  const orders: Array<Order> = []
  for (let start = 0; start < parts.length; start += DETAILS_AT_ONCE) {
    const answers = parts.slice(start, start + DETAILS_AT_ONCE).map(getDetails)
    orders.push(...(await Promise.all(answers)).flat())
  }
  return orders
}

/** Under the key of the orders, so that every change to one counts them again. */
export const orderCountsQuery = queryOptions({
  queryKey: [...ordersResource.keys.all, 'counts'],
  queryFn: ({ signal }) => http.get('/orders/counts', orderCountsSchema, { signal }),
})

/** The staff page is only for admins; these names are for whoever sees orders. */
export const orderStaffQuery = queryOptions({
  queryKey: [...ordersResource.keys.all, 'staff'],
  queryFn: ({ signal }) => http.get('/orders/staff', orderStaffSchema, { signal }),
})

/** For what must not happen twice: the key of `useOnceKey`. */
interface Once {
  key: string
}
interface Unshipped {
  fulfillmentOrderLineId: number
  quantity: number
}

/** What comes back, and what the customer gets instead of their money. */
export interface ReturnTerms {
  items: Array<
    Unshipped & {
      fulfillmentId: number
      reason: ReturnReason
      note: string
      restockingFee: number
    }
  >
  exchange: Array<ExchangeItem>
  shippingFee: number
}
export interface ExchangeItem {
  variantId: number
  quantity: number
  /** On top of the price it gets, for all of them together. */
  discount: number
}
/** What arrived of a return. */
export interface Arrival {
  locationId: number
  items: Array<{ returnLineId: number; quantity: number; restock: boolean }>
  /** The new products can ship already, although more has to come back. */
  sendExchange: boolean
}

const { action } = ordersResource
/** What lets people do something to an order that is there. */
export const orderActionPermissions = [
  'orders.edit',
  'orders.pay',
  'orders.ship',
  'orders.return',
  'orders.cancel',
  'orders.refund',
] as const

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
  /** Ships them from another location. */
  move: (id: number) =>
    action<
      Once & {
        fulfillmentOrderId: number
        locationId: number
        items: Array<Unshipped>
        /** Starts a stock transfer for what the location doesn't have. */
        transfer: boolean
      }
    >(id, 'moves'),
  addItem: (id: number) => action<Once & { variantId: number; quantity: number }>(id, 'items'),
  removeItems: (id: number) =>
    action<Once & { items: Array<Unshipped>; restock: boolean; reason: CancelReason }>(
      id,
      'removals',
    ),
  cancel: (id: number) => action<{ reason: CancelReason; restock: boolean }>(id, 'cancel'),
  startReturn: (id: number) =>
    action<
      Once &
        ReturnTerms & {
          /** The customer asked for it; staff approve or decline it later. */
          requested: boolean
        }
    >(id, 'returns'),
  approveReturn: (id: number, returnId: number) =>
    action<{ shippingFee: number }>(id, `returns/${returnId}/approve`),
  declineReturn: (id: number, returnId: number) =>
    action<{ reason: string }>(id, `returns/${returnId}/decline`),
  receive: (id: number, returnId: number) =>
    action<
      Once &
        Arrival & {
          /** Money given back right away: all that the shop owes after this, or nothing. */
          refund: number
        }
    >(id, `returns/${returnId}/receipts`),
  changeExchange: (id: number, returnId: number) =>
    action<{ items: Array<ExchangeItem> }>(id, `returns/${returnId}/exchange`),
  /** Before the old products are back. */
  sendExchange: (id: number, returnId: number) => action(id, `returns/${returnId}/exchange/send`),
  closeReturn: (id: number, returnId: number) => action(id, `returns/${returnId}/close`),
  refund: (id: number) =>
    action<
      Once & {
        amount: number
        keepOwing: boolean
        reason: string
        /** Staff gave it back in another way than through the gateway. */
        refundOutside: boolean
      }
    >(id, 'refunds'),
  deliver: (id: number, fulfillmentId: number) =>
    action<{ status: DeliveryStatus }>(id, `fulfillments/${fulfillmentId}/delivery`),
  /** Its waybill goes too, if the carrier still can. */
  cancelShipment: (id: number, fulfillmentId: number) =>
    action<void>(id, `fulfillments/${fulfillmentId}/cancel`),
  archive: (id: number) => action<{ archived: boolean }>(id, 'archive'),
}

const destinationsSchema = z.object({
  items: z.array(
    z.object({
      fulfillmentOrderId: z.number().int(),
      locationId: z.number().int(),
      location: z.string(),
      lines: z.array(
        z.object({
          fulfillmentOrderLineId: z.number().int(),
          /** Units that could move right away. */
          ready: z.number().int(),
          /** With a stock transfer for those that the location doesn't have. */
          movable: z.number().int(),
        }),
      ),
    }),
  ),
})

/** Where else the products of an order could ship from. Under its key, so that a change to the order asks again. */
export const destinationsQuery = (orderId: number) =>
  queryOptions({
    queryKey: [...ordersResource.keys.all, 'moves', orderId],
    queryFn: async ({ signal }) =>
      (await http.get(`/orders/${orderId}/moves`, destinationsSchema, { signal })).items,
  })

const settlement = (path: string, body: object) =>
  queryOptions({
    queryKey: ['settlement', path, body],
    queryFn: ({ signal }) =>
      http.post(`/orders/${path}/preview`, settlementSchema, { body, signal }),
    staleTime: 0,
    gcTime: 60_000,
    retry: (failures, error) => failures < 3 && !(error instanceof ApiError && error.status < 500),
  })
/** The money once everything of a return is back. */
export const returnSettlement = (id: number, terms: ReturnTerms) =>
  settlement(`${id}/returns`, terms)
/** The money after receiving this. */
export const receiptSettlement = (id: number, returnId: number, arrival: Arrival) =>
  settlement(`${id}/returns/${returnId}/receipts`, arrival)

/** The most orders that the API takes in one request. */
const BATCH_SIZE = 100

/**
 * `list` is the field of the body that holds the orders. More of them than fit go in several
 * requests. After one that failed it's safe to send them all again: `Once` covers every part.
 */
const batch = <TBody extends object>(name: string, list: keyof TBody) =>
  mutationOptions({
    mutationFn: async (body: TBody) => {
      const all = body[list] as Array<unknown>
      const results: z.infer<typeof batchSchema>['results'] = []
      for (let start = 0; start < all.length; start += BATCH_SIZE) {
        const part = { ...body, [list]: all.slice(start, start + BATCH_SIZE) }
        const answer = await http.post(`/orders/batch/${name}`, batchSchema, { body: part })
        results.push(...answer.results)
      }
      return { results }
    },
    // Also after a failure, which can come after a part that worked.
    onSettled: (_results, _error, _body, _onMutateResult, { client }) =>
      ordersResource.invalidate(client),
  })

/** The same thing done to several orders. Those that can't be changed don't stop the rest. */
export const batchActions = {
  /** Ships everything that's left of them. */
  ship: () =>
    batch<Once & { carrier: string; items: Array<{ orderId: number; trackingNumber: string }> }>(
      'shipments',
      'items',
    ),
  pay: () =>
    batch<Once & { gateway: Gateway; items: Array<{ orderId: number; amount: number }> }>(
      'payments',
      'items',
    ),
  /** Marks every parcel of them that's on its way as delivered. */
  deliver: () => batch<{ orderIds: Array<number> }>('deliveries', 'orderIds'),
  archive: () => batch<{ orderIds: Array<number> }>('archive', 'orderIds'),
}

/** Corrects who carries a parcel, and its number. */
export const updateTracking = (id: number, fulfillmentId: number) =>
  mutationOptions({
    mutationFn: (body: { carrier: string; trackingNumber: string }) =>
      http.patch(`/orders/${id}/fulfillments/${fulfillmentId}`, orderSchema, { body }),
    onSuccess: (order, _body, _onMutateResult, { client }) => ordersResource.saved(client, order),
  })

const gatewaySchema = z.object({
  /** What payments through it have as their gateway. */
  id: z.string(),
  name: z.string(),
  /** It only pretends: no money moves. */
  test: z.boolean(),
  /** New payments go through it. Older ones can have gone through another one. */
  used: z.boolean(),
})

/** What customers can pay online through. Another one is added in the API, in `cmd/api/main.go`. */
export const gatewaysQuery = queryOptions({
  queryKey: ['payment-gateways'],
  queryFn: async ({ signal }) => {
    const schema = z.object({ items: z.array(gatewaySchema) })
    return (await http.get('/payment-gateways', schema, { signal })).items
  },
  staleTime: Infinity, // A setting of the server.
})

/** The one that takes online payments. Undefined when the shop has none. */
export const useGateway = () => useQuery(gatewaysQuery).data?.find(({ used }) => used)

/** Names the way in which an order was paid, online or not. */
export function useGatewayName() {
  const { data } = useQuery(gatewaysQuery)
  const labels: Record<string, string> = gatewayLabels
  return (id: string) => {
    const online = data?.find((one) => one.id === id)
    if (online?.test) return m.orders_online_test()
    return online?.name ?? labels[id] ?? readable(id)
  }
}

/** Whether customers with an email address hear about what happens to their orders. */
export const emailsQuery = queryOptions({
  queryKey: ['order-emails'],
  queryFn: async ({ signal }) =>
    (await http.get('/orders/emails', z.object({ on: z.boolean() }), { signal })).on,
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
  language: Language
  /** Null: an order without a channel, at the normal prices. */
  channelId: number | null
  /** The customer collects it here. Null: it's delivered. */
  pickupLocationId: number | null
  address: AddressInput | null
  /** Null: the same as the delivery address. */
  billingAddress: AddressInput | null
  lines: Array<{
    variantId: number
    quantity: number
    properties?: Record<string, unknown>
    /** An amount is for each of them. */
    discount: ManualDiscount | null
  }>
  codes: Array<string>
  /** Off the whole order, on top of everything else. */
  discount: ManualDiscount | null
  shippingMethodId: number | null
  paymentMethod: Gateway
  note: string
}

/** Drafts that staff left, and carts that customers left. */
export const draftsResource = createResource<SavedDraft, never, never, SavedDraftRow>({
  key: 'draft-orders',
  path: '/draft-orders',
  schema: savedDraftSchema,
  row: savedDraftRowSchema,
})

const saveDraft = (id: string, body: Draft, signal?: AbortSignal) =>
  http.put(`/draft-orders/${id}`, quoteSchema, { body, signal })

/** Saves the draft and gets its price. A query, because the page only shows the answer. */
export const draftQuote = (id: string, draft: Draft) =>
  queryOptions({
    queryKey: ['draft-order', id, draft],
    queryFn: async ({ signal, client }) => {
      const quote = await saveDraft(id, draft, signal)
      void client.invalidateQueries({ queryKey: draftsResource.keys.all, refetchType: 'none' })
      return quote
    },
    // Prices and stock can change while someone is on the phone.
    staleTime: 0,
    gcTime: 60_000,
    // Asking again only helps when it was the connection or the server. A refusal
    // of what's entered shows at once.
    retry: (failures, error) =>
      failures < 3 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
  })

/**
 * The draft is still on screen after this, and getting its price saves it, which would bring it
 * back. So a price that's on its way is stopped, and nothing on screen is fetched again.
 */
export const deleteDraft = (id: string) =>
  mutationOptions<void, Error, void, unknown>({
    mutationKey: ['delete-draft', id],
    mutationFn: () => draftsResource.api.remove(id),
    onMutate: (_variables, { client }) => client.cancelQueries({ queryKey: ['draft-order', id] }),
    onSuccess: (_data, _variables, _onMutateResult, { client }) =>
      client.invalidateQueries({ refetchType: 'none' }),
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

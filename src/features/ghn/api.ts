import { mutationOptions, queryOptions, skipToken } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { ApiError } from '../../lib/api/errors'
import { http } from '../../lib/api/http'
import { ordersResource } from '../orders/api'
import { inspections } from './model'
import type { Inspection } from './model'

const defaultsSchema = z.object({
  inspection: z.enum(inspections),
  /** In centimeters, as the two others. */
  length: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
})
export type ParcelDefaults = z.infer<typeof defaultsSchema>

/** The shop's account at GHN, a company that delivers parcels. */
const connectionSchema = defaultsSchema.extend({
  /** Whether the server can keep the token. It needs SECRETS_KEY for that. */
  available: z.boolean(),
  /** The address to give GHN, so that it reports changes right away. */
  reportTo: z.string(),
  connected: z.boolean(),
  /** The end of it, to recognize it by. */
  token: z.string(),
  /** It's an account of GHN's staging, where nobody picks parcels up. */
  test: z.boolean(),
  /** Where GHN gets what a location ships. A location without one can't ship with GHN. */
  pickups: z.array(
    z.object({
      locationId: z.number().int(),
      shopId: z.number().int(),
      name: z.string(),
      address: z.string(),
    }),
  ),
  problem: z.enum(['', 'token', 'failed']),
  /** When a check last worked. */
  checkedAt: z.string().nullable(),
})
export type GhnConnection = z.infer<typeof connectionSchema>

const shopsSchema = z.object({
  test: z.boolean(),
  items: z.array(
    z.object({ id: z.number().int(), name: z.string(), phone: z.string(), address: z.string() }),
  ),
})
export type GhnShops = z.infer<typeof shopsSchema>

/** Only for people who can change the shop's settings. */
export const connectionQuery = queryOptions({
  queryKey: ['ghn-settings'],
  queryFn: ({ signal }) => http.get('/ghn-settings', connectionSchema, { signal }),
})

/** Orders say how GHN can deliver them, which changes with the account. */
const saved = async (connection: GhnConnection, client: QueryClient) => {
  await client.cancelQueries({ queryKey: connectionQuery.queryKey })
  client.setQueryData(connectionQuery.queryKey, connection)
  await client.invalidateQueries()
}

/** The token never comes back from the API. Empty: the one that is connected. */
export const findShops = mutationOptions({
  mutationFn: (token: string) => http.post('/ghn-settings/shops', shopsSchema, { body: { token } }),
})

export const connectGhn = mutationOptions({
  mutationFn: (
    body: ParcelDefaults & {
      token: string
      pickups: Array<{ locationId: number; shopId: number }>
    },
  ) => http.put('/ghn-settings', connectionSchema, { body }),
  onSuccess: (connection, _body, _onMutateResult, { client }) => saved(connection, client),
})

export const checkConnection = mutationOptions({
  mutationFn: () => http.post('/ghn-settings/check', connectionSchema),
  onSuccess: (connection, _body, _onMutateResult, { client }) => saved(connection, client),
})

export const disconnectGhn = mutationOptions({
  mutationFn: () => http.delete('/ghn-settings'),
  onSuccess: (_data, _body, _onMutateResult, { client }) => client.invalidateQueries(),
})

const wardSchema = z.object({ id: z.number().int(), name: z.string(), province: z.string() })

const optionsSchema = z.object({
  /** The shop has connected GHN, and the order goes to an address in Vietnam. If not, the rest is empty. */
  usable: z.boolean(),
  test: z.boolean(),
  /** Where the address is in GHN's list. Null when staff have to choose. */
  ward: wardSchema.nullable(),
  /** GHN has the ward by its name. Otherwise staff chose it, and can choose another. */
  byName: z.boolean(),
  /** What they can choose from. Empty with `byName`, or if GHN doesn't know the province. */
  wards: z.array(wardSchema),
  /** Where GHN picks up. */
  locations: z.array(z.number().int()),
  /** Of one of each product in the order, in grams. Zero if the shop hasn't entered it. */
  weights: z.array(z.object({ lineId: z.number().int(), weight: z.number().int() })),
  defaults: defaultsSchema.extend({ inspection: z.string() }),
})
export type GhnOptions = z.infer<typeof optionsSchema>

/** How GHN can deliver an order. Under its key, so that a change to the order asks again. */
export const ghnOptionsQuery = (orderId: number) =>
  queryOptions({
    queryKey: [...ordersResource.keys.all, 'ghn', orderId],
    queryFn: ({ signal }) => http.get(`/orders/${orderId}/ghn`, optionsSchema, { signal }),
  })

/** Products that haven't shipped yet, or a parcel that has no waybill. */
export type ParcelContents =
  | {
      fulfillmentOrderId: number
      items: Array<{ fulfillmentOrderLineId: number; quantity: number }>
    }
  | { fulfillmentId: number }

export interface GhnParcel {
  weight: number
  length: number
  width: number
  height: number
  inspection: Inspection
  cod: number
  insurance: number
  note: string
  /** 0: the address is in GHN's list by its name. */
  wardId: number
}

/** What GHN charges for a parcel. It doesn't make a waybill. */
export const quoteQuery = (
  orderId: number,
  body: (ParcelContents & { parcel: GhnParcel }) | null,
) =>
  queryOptions({
    queryKey: ['ghn-quote', orderId, body],
    queryFn: body
      ? ({ signal }) =>
          http.post(
            `/orders/${orderId}/ghn/preview`,
            z.object({ fee: z.number().int(), expectedAt: z.string().nullable() }),
            { body, signal },
          )
      : skipToken,
    staleTime: 60_000,
    retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
  })

export const labelSizes = ['a5', '80x80', '52x70'] as const
export type LabelSize = (typeof labelSizes)[number]

export const waybillActions = {
  /** Has GHN pick the parcel up, and ships what's in it. */
  book: (orderId: number) =>
    ordersResource.action<{ key: string; parcel: GhnParcel } & ParcelContents>(orderId, 'ghn'),
  cancel: (orderId: number, code: string) =>
    ordersResource.action(orderId, `ghn/${encodeURIComponent(code)}/cancel`),
  /** The address of a page at GHN to print from, which works for half an hour. */
  label: (orderId: number) =>
    mutationOptions({
      mutationFn: ({ code, size }: { code: string; size: LabelSize }) =>
        http.post(
          `/orders/${orderId}/ghn/${encodeURIComponent(code)}/label`,
          z.object({ url: z.url({ protocol: /^https?$/ }) }),
          { body: { size } },
        ),
    }),
}

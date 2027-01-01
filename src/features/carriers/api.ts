import { mutationOptions, queryOptions, skipToken, useSuspenseQuery } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { ApiError } from '../../lib/api/errors'
import { http } from '../../lib/api/http'
import { ordersResource } from '../orders/api'
import { companySchema, inspections } from './model'
import type { Company, Inspection, Transport } from './model'

/** The companies that can pick parcels up for the shop, whether it has an account there or not. */
export const companiesQuery = queryOptions({
  queryKey: ['carrier-companies'],
  queryFn: async ({ signal }) => {
    const schema = z.object({ items: z.array(companySchema) })
    return (await http.get('/carriers/companies', schema, { signal })).items
  },
  staleTime: Infinity, // A part of the server's program.
})

/** Finds one of them by its id. The route loads `companiesQuery`. */
export function useCompanies() {
  const { data } = useSuspenseQuery(companiesQuery)
  return (id: string) => data.find((one) => one.id === id) ?? gone(id)
}

/** One that the server doesn't have anymore, though old parcels went with it. */
const gone = (id: string): Company => ({
  id,
  name: id,
  fullName: id,
  accountPage: '',
  whatItNeeds: '',
  whereToFindToken: '',
  needsShopCode: false,
  asksForSize: false,
  asksForTransport: false,
  inspections: [...inspections],
  insurance: { min: 0, max: 0 },
  labelSizes: [],
  tracking: '',
})

const defaultsSchema = z.object({
  inspection: z.enum(inspections),
  /** In centimeters, as the two others. */
  length: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
})
export type ParcelDefaults = z.infer<typeof defaultsSchema>

/** The shop's account at a company that delivers parcels. */
const connectionSchema = defaultsSchema.extend({
  carrier: z.string(),
  /** Whether the server can keep the token. It needs SECRETS_KEY for that. */
  available: z.boolean(),
  /** The address to give the carrier, so that it reports changes right away. Empty if it never does. */
  reportTo: z.string(),
  connected: z.boolean(),
  /** The end of it, to recognize it by. */
  token: z.string(),
  /** Empty for those that don't have one. */
  shopCode: z.string(),
  /** It's an account of the carrier's staging, where nobody picks parcels up. */
  test: z.boolean(),
  /** Where the carrier gets what a location ships. A location without one can't ship with it. */
  pickups: z.array(
    z.object({
      locationId: z.number().int(),
      placeId: z.number().int(),
      name: z.string(),
      address: z.string(),
    }),
  ),
  problem: z.enum(['', 'token', 'failed']),
  /** When a check last worked. */
  checkedAt: z.string().nullable(),
})
export type Connection = z.infer<typeof connectionSchema>

const placesSchema = z.object({
  test: z.boolean(),
  items: z.array(
    z.object({ id: z.number().int(), name: z.string(), phone: z.string(), address: z.string() }),
  ),
})
export type Places = z.infer<typeof placesSchema>

/** Of every carrier, connected or not. Only for people who can change the shop's settings. */
export const connectionsQuery = queryOptions({
  queryKey: ['carriers'],
  queryFn: async ({ signal }) => {
    const schema = z.object({ items: z.array(connectionSchema) })
    return (await http.get('/carriers', schema, { signal })).items
  },
})

/** Orders say how they can be delivered, which changes with the account. */
const saved = async (connection: Connection, client: QueryClient) => {
  await client.cancelQueries({ queryKey: connectionsQuery.queryKey })
  client.setQueryData(connectionsQuery.queryKey, (all) =>
    all?.map((one) => (one.carrier === connection.carrier ? connection : one)),
  )
  await client.invalidateQueries()
}

/** What the shop signs in with. The token never comes back from the API. Empty: the one in use. */
interface Login {
  token: string
  shopCode: string
}

export const connectionActions = (carrier: string) => ({
  findPlaces: mutationOptions({
    mutationFn: (login: Login) =>
      http.post(`/carriers/${carrier}/places`, placesSchema, { body: login }),
  }),
  connect: mutationOptions({
    mutationFn: (
      body: Login & ParcelDefaults & { pickups: Array<{ locationId: number; placeId: number }> },
    ) => http.put(`/carriers/${carrier}`, connectionSchema, { body }),
    onSuccess: (connection, _body, _onMutateResult, { client }) => saved(connection, client),
  }),
  check: mutationOptions({
    mutationFn: () => http.post(`/carriers/${carrier}/check`, connectionSchema),
    onSuccess: (connection, _body, _onMutateResult, { client }) => saved(connection, client),
  }),
  disconnect: mutationOptions({
    mutationFn: () => http.delete(`/carriers/${carrier}`),
    onSuccess: (_data, _body, _onMutateResult, { client }) => client.invalidateQueries(),
  }),
})

const wardSchema = z.object({ id: z.number().int(), name: z.string(), province: z.string() })

const offerSchema = z.object({
  carrier: z.string(),
  test: z.boolean(),
  /** Where the address is in the carrier's list. Null when staff have to choose, or without such a list. */
  ward: wardSchema.nullable(),
  /** The carrier finds the ward by its name. Otherwise staff chose it, and can choose another. */
  byName: z.boolean(),
  /** What they can choose from. Empty with `byName`, or if the carrier doesn't know the province. */
  wards: z.array(wardSchema),
  /** Where the carrier picks up. */
  locations: z.array(z.number().int()),
  defaults: defaultsSchema,
})
/** How one carrier can deliver an order. */
export type Offer = z.infer<typeof offerSchema>

const optionsSchema = z.object({
  /** Of the carriers that the shop has connected. None for an address outside Vietnam. */
  offers: z.array(offerSchema),
  /** Of one of each product in the order, in grams. Zero if the shop hasn't entered it. */
  weights: z.array(z.object({ lineId: z.number().int(), weight: z.number().int() })),
})
export type DeliveryOptions = z.infer<typeof optionsSchema>

/** How an order can be delivered. Under its key, so that a change to the order asks again. */
export const deliveryOptionsQuery = (orderId: number) =>
  queryOptions({
    queryKey: [...ordersResource.keys.all, 'carriers', orderId],
    queryFn: ({ signal }) => http.get(`/orders/${orderId}/carriers`, optionsSchema, { signal }),
  })

/** Products that haven't shipped yet, or a parcel that has no waybill. */
export type ParcelContents =
  | {
      fulfillmentOrderId: number
      items: Array<{ fulfillmentOrderLineId: number; quantity: number }>
    }
  | { fulfillmentId: number }

interface Parcel {
  transport: Transport
  weight: number
  length: number
  width: number
  height: number
  inspection: Inspection
  cod: number
  insurance: number
  note: string
  /** 0: the carrier finds it by its name. */
  wardId: number
}

type Shipment = ParcelContents & { carrier: string; parcel: Parcel }

/** What a carrier charges for a parcel. It doesn't make a waybill. */
export const quoteQuery = (orderId: number, body: Shipment | null) =>
  queryOptions({
    queryKey: ['carrier-quote', orderId, body],
    queryFn: body
      ? async ({ signal }) => ({
          carrier: body.carrier,
          ...(await http.post(
            `/orders/${orderId}/waybills/preview`,
            z.object({ fee: z.number().int(), expectedAt: z.string().nullable() }),
            { body, signal },
          )),
        })
      : skipToken,
    staleTime: 60_000,
    retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
  })

export const waybillActions = {
  /** Has the carrier pick the parcel up, and ships what's in it. */
  book: (orderId: number) => ordersResource.action<{ key: string } & Shipment>(orderId, 'waybills'),
  cancel: (orderId: number, code: string) =>
    ordersResource.action(orderId, `waybills/${encodeURIComponent(code)}/cancel`),
  /** A page to print from, which works for half an hour, or a PDF in base64. */
  label: (orderId: number) =>
    mutationOptions({
      mutationFn: ({ code, size }: { code: string; size: string }) =>
        http.post(
          `/orders/${orderId}/waybills/${encodeURIComponent(code)}/label`,
          z.object({
            url: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]),
            pdf: z.base64().nullable(),
          }),
          { body: { size } },
        ),
    }),
}

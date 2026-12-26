import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { optionalWhole } from '../../lib/money'

export const customerStates = ['guest', 'active', 'disabled'] as const
export type CustomerState = (typeof customerStates)[number]
export const customerStateLabels: Record<CustomerState, string> = {
  guest: 'No account',
  active: 'Has account',
  disabled: 'Blocked',
}
export const customerStateTones: Record<CustomerState, BadgeTone> = {
  guest: 'gray',
  active: 'green',
  disabled: 'red',
}

export const customerSortKeys = ['name', 'createdAt', 'orderCount', 'spent'] as const
export type CustomerSortKey = (typeof customerSortKeys)[number]

export const customerRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  state: z.enum(customerStates),
  orderCount: z.number().int(),
  spent: z.number().int(),
  createdAt: z.string(),
})
export type CustomerRow = z.infer<typeof customerRowSchema>

/** Addresses are stored as one document, hence the other style of names. */
export const addressSchema = z.object({
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  phone: z.string().optional(),
  address1: z.string().optional(),
  ward: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
})
export type Address = z.infer<typeof addressSchema>

export const addressLines = (address: Address) =>
  [
    [address.first_name, address.last_name].filter(Boolean).join(' '),
    address.address1,
    [address.ward, address.city].filter(Boolean).join(', '),
    address.country,
    address.phone,
  ].filter(Boolean)

export const customerSchema = z.object({
  id: z.number().int(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  state: z.enum(customerStates),
  acceptsMarketing: z.boolean(),
  createdAt: z.string(),
  orderCount: z.number().int(),
  spent: z.number().int(),
  groupIds: z.array(z.number().int()),
  /** The first is the default. */
  addresses: z.array(addressSchema),
})
export type Customer = z.infer<typeof customerSchema>

export const customerName = (customer: Customer) =>
  [customer.firstName, customer.lastName].filter(Boolean).join(' ') ||
  customer.email ||
  customer.phone ||
  'Customer'

const addressFields = z.object({
  first_name: z.string().trim(),
  last_name: z.string().trim(),
  phone: z.string().trim(),
  address1: z.string().trim(),
  ward: z.string().trim(),
  city: z.string().trim(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/, 'Use a two-letter code such as VN.'),
})
/** An address with nothing but the prefilled country is no address. */
export const addressFormSchema = addressFields.transform((address) => {
  const onlyCountry = Object.entries(address).every(([field, text]) => field === 'country' || !text)
  return onlyCountry ? { ...address, country: '' } : address
})
export type AddressForm = z.input<typeof addressFormSchema>

export const toAddressForm = (address: Address | null): AddressForm => ({
  first_name: address?.first_name ?? '',
  last_name: address?.last_name ?? '',
  phone: address?.phone ?? '',
  address1: address?.address1 ?? '',
  ward: address?.ward ?? '',
  city: address?.city ?? '',
  country: address?.country ?? 'VN',
})

const nullIfEmpty = (text: string) => text || null

export const customerFormSchema = z.object({
  firstName: z.string().trim().max(100, 'Keep it under 100 characters.').transform(nullIfEmpty),
  lastName: z.string().trim().max(100, 'Keep it under 100 characters.').transform(nullIfEmpty),
  email: z.union([z.literal(''), z.email('Enter a valid email address.')]).transform(nullIfEmpty),
  phone: z.string().trim().max(30, 'Keep it under 30 characters.').transform(nullIfEmpty),
  state: z.enum(customerStates),
  acceptsMarketing: z.boolean(),
  groupIds: z.array(z.number()),
  addresses: z
    .array(addressFormSchema)
    .transform((addresses) => addresses.filter((address) => Object.values(address).some(Boolean))),
})
export type CustomerForm = z.input<typeof customerFormSchema>
export type CustomerInput = z.output<typeof customerFormSchema>

export const toCustomerForm = (customer: Customer): CustomerForm => ({
  firstName: customer.firstName ?? '',
  lastName: customer.lastName ?? '',
  email: customer.email ?? '',
  phone: customer.phone ?? '',
  state: customer.state,
  acceptsMarketing: customer.acceptsMarketing,
  groupIds: customer.groupIds,
  // There's always one to fill in.
  addresses:
    customer.addresses.length > 0 ? customer.addresses.map(toAddressForm) : [toAddressForm(null)],
})

export const groupSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  minOrders: z.number().int().nullable(),
  /** Customers added by hand. */
  memberCount: z.number().int(),
})
export type CustomerGroup = z.infer<typeof groupSchema>

export const groupFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Keep it under 80 characters.'),
  minOrders: optionalWhole(),
})
export type GroupInput = z.output<typeof groupFormSchema>

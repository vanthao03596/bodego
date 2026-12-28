import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { formatPhone } from '../../lib/format'
import { optionalWhole } from '../../lib/money'
import { shopRegion } from '../../lib/region'

export const customerStates = ['guest', 'active', 'disabled'] as const
export type CustomerState = (typeof customerStates)[number]
export const customerStateLabels: Record<CustomerState, string> = {
  guest: 'Chưa có tài khoản',
  active: 'Có tài khoản',
  disabled: 'Đã chặn',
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
    [address.last_name, address.first_name].filter(Boolean).join(' '),
    address.address1,
    [address.ward, address.city].filter(Boolean).join(', '),
    address.country,
    address.phone && formatPhone(address.phone),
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
  [customer.lastName, customer.firstName].filter(Boolean).join(' ') ||
  customer.email ||
  customer.phone ||
  'Khách hàng'

/** The numbers that the API takes. */
const phonePattern = /^((\+|00)[1-9]\d{7,14}|0(?!0)\d{6,13})$/

const addressFields = z.object({
  first_name: z.string().trim(),
  last_name: z.string().trim(),
  phone: z
    .string()
    .trim()
    .refine((text) => text === '' || phonePattern.test(text.replaceAll(/[ .()-]/g, '')), {
      message: 'Nhập số điện thoại, ví dụ 0901 234 567.',
    }),
  address1: z.string().trim(),
  ward: z.string().trim(),
  city: z.string().trim(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/, 'Dùng mã hai chữ cái, ví dụ VN.'),
})
/** An address with nothing but the prefilled country is no address. */
export const addressFormSchema = addressFields.transform((address) => {
  const onlyCountry = Object.entries(address).every(([field, text]) => field === 'country' || !text)
  return onlyCountry ? { ...address, country: '' } : address
})
export type AddressForm = z.input<typeof addressFormSchema>

/** What a parcel needs to arrive, that this address doesn't have. */
export const missingFromAddress = ({ address1, city }: Address) => [
  ...(address1?.trim() ? [] : (['address1'] as const)),
  ...(city?.trim() ? [] : (['city'] as const)),
]

export const toAddressForm = (address: Address | null): AddressForm => ({
  first_name: address?.first_name ?? '',
  last_name: address?.last_name ?? '',
  phone: address?.phone ?? '',
  address1: address?.address1 ?? '',
  ward: address?.ward ?? '',
  city: address?.city ?? '',
  country: address?.country ?? shopRegion().region.country,
})

export const isSameAddress = (one: AddressForm, other: AddressForm) =>
  addressKeys.every((field) => one[field] === other[field])
const addressKeys = addressFields.keyof().options

const nullIfEmpty = (text: string) => text || null

export const customerFormSchema = z.object({
  firstName: z.string().trim().max(100, 'Nhập tối đa 100 ký tự.').transform(nullIfEmpty),
  lastName: z.string().trim().max(100, 'Nhập tối đa 100 ký tự.').transform(nullIfEmpty),
  email: z.union([z.literal(''), z.email('Nhập địa chỉ email hợp lệ.')]).transform(nullIfEmpty),
  phone: z.string().trim().max(30, 'Nhập tối đa 30 ký tự.').transform(nullIfEmpty),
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
  name: z.string().trim().min(1, 'Nhập tên.').max(80, 'Nhập tối đa 80 ký tự.'),
  minOrders: optionalWhole(),
})
export type GroupInput = z.output<typeof groupFormSchema>

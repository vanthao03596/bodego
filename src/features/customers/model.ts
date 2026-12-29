import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { formatCountry, lowerFirst } from '../../lib/format'
import { optionalWhole } from '../../lib/money'
import { formatPhone, isPhone, phoneExample } from '../../lib/phone'
import { shopRegion } from '../../lib/region'
import {
  findState,
  fullName,
  isPostcode,
  partLabel,
  postalLines,
  postcodeExample,
  requiredParts,
  statesOf,
} from './address'
import type { Part } from './address'
import { languages, t } from '../../lib/text'
import type { Language } from '../../lib/text'

export const customerStates = ['guest', 'active', 'disabled'] as const
export type CustomerState = (typeof customerStates)[number]
export const customerStateLabels: Record<CustomerState, string> = {
  guest: t('Chưa có tài khoản'),
  active: t('Có tài khoản'),
  disabled: t('Đã chặn'),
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
  address2: z.string().optional(),
  ward: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postcode: z.string().optional(),
  country: z.string().optional(),
})
export type Address = z.infer<typeof addressSchema>

const shopCountry = () => shopRegion().region.country

/** The way people in its country write it. The country itself only if it isn't the shop's. */
export function addressLines(address: Address, language?: Language) {
  const country = address.country || shopCountry()
  return [
    fullName({ first: address.first_name, last: address.last_name }, country),
    ...postalLines(country, address),
    country === shopCountry() ? '' : formatCountry(country, language),
    address.phone && formatPhone(address.phone),
  ].filter(Boolean)
}

export const customerSchema = z.object({
  id: z.number().int(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  /** What they read when they last ordered. Null if nobody knows. */
  language: z.enum(languages).nullable(),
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
  fullName({ first: customer.firstName, last: customer.lastName }) ||
  customer.email ||
  toPhoneForm(customer.phone) ||
  t('Khách hàng // one')

/** A customer's own number. Without a country code it's one of the shop's country. */
export const phoneFormSchema = z
  .string()
  .trim()
  .max(30, t('Nhập tối đa 30 ký tự.'))
  .refine((phone) => !phone || isPhone(phone, shopCountry()), {
    error: () =>
      t('Nhập số điện thoại, ví dụ {example}.', { example: phoneExample(shopCountry()) }),
  })
export const toPhoneForm = (phone: string | null) => (phone ? formatPhone(phone) : '')

const addressFields = z.object({
  first_name: z.string().trim(),
  last_name: z.string().trim(),
  phone: z.string().trim(),
  address1: z.string().trim(),
  address2: z.string().trim(),
  ward: z.string().trim(),
  city: z.string().trim(),
  /** By any of its names: the box has "California (CA)". */
  state: z.string().trim(),
  postcode: z.string().trim(),
  country: z.string(),
})

/** What the API would refuse, by the country of the address. */
export const addressFormSchema = addressFields
  .superRefine(({ country, phone, state, postcode }, context) => {
    const refuse = (field: string, message: string) =>
      context.addIssue({ code: 'custom', path: [field], message })
    if (phone && !isPhone(phone, country)) {
      refuse('phone', t('Nhập số điện thoại, ví dụ {example}.', { example: phoneExample(country) }))
    }
    if (state && statesOf(country).length > 0 && !findState(country, state)) {
      refuse(
        'state',
        t('Chọn {name} có trong danh sách.', {
          name: lowerFirst(partLabel(country, 'state')),
        }),
      )
    }
    if (postcode && !isPostcode(country, postcode)) {
      const example = postcodeExample(country) ?? ''
      refuse('postcode', t('Nhập đúng dạng, ví dụ {example}.', { example }))
    }
  })
  .transform((address) => {
    // An address with nothing but the prefilled country is no address.
    const only = Object.entries(address).every(([field, text]) => field === 'country' || !text)
    return {
      ...address,
      state: findState(address.country, address.state)?.value ?? address.state,
      country: only ? '' : address.country,
    }
  })
export type AddressForm = z.input<typeof addressFormSchema>

/** What a parcel needs to arrive, that this address doesn't have. */
export const missingFromAddress = (address: Address) => {
  const country = address.country || shopCountry()
  return requiredParts(country).filter((part) => !address[part]?.trim())
}

/** What to do about a part that's missing. */
export function askForPart(country: string, part: Part) {
  if (part === 'address1') return t('Nhập số nhà và tên đường.')
  const choose = part === 'state' && statesOf(country).length > 0
  const name = lowerFirst(partLabel(country, part))
  return choose ? t('Chọn {name}.', { name }) : t('Nhập {name}.', { name })
}

export function toAddressForm(address: Address | null): AddressForm {
  const country = address?.country || shopCountry()
  const state = address?.state ?? ''
  return {
    first_name: address?.first_name ?? '',
    last_name: address?.last_name ?? '',
    phone: address?.phone ? formatPhone(address.phone, country) : '',
    address1: address?.address1 ?? '',
    address2: address?.address2 ?? '',
    ward: address?.ward ?? '',
    city: address?.city ?? '',
    state: findState(country, state)?.label ?? state,
    postcode: address?.postcode ?? '',
    country,
  }
}

/** Whether they say the same, also when one has "California (CA)" and the other CA. */
/** Whether it says where, and not only who is there. */
export const hasPlace = ({ address1, address2, ward, city, state, postcode }: AddressForm) =>
  [address1, address2, ward, city, state, postcode].some(Boolean)

/** For an address that isn't on screen: a mistake in it must not hold back the rest of the form. */
export const hiddenAddress = (address: AddressForm) =>
  addressFormSchema.safeParse(address).success ? address : toAddressForm(null)

export function isSameAddress(one: AddressForm, other: AddressForm) {
  const state = (address: AddressForm) =>
    findState(address.country, address.state)?.value ?? address.state
  return addressKeys.every((field) =>
    field === 'state' ? state(one) === state(other) : one[field] === other[field],
  )
}
const addressKeys = addressFields.keyof().options

const nullIfEmpty = (text: string) => text || null

export const customerFormSchema = z.object({
  firstName: z.string().trim().max(100, t('Nhập tối đa 100 ký tự.')).transform(nullIfEmpty),
  lastName: z.string().trim().max(100, t('Nhập tối đa 100 ký tự.')).transform(nullIfEmpty),
  email: z.union([z.literal(''), z.email(t('Nhập địa chỉ email hợp lệ.'))]).transform(nullIfEmpty),
  phone: phoneFormSchema.transform(nullIfEmpty),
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
  phone: toPhoneForm(customer.phone),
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
  name: z.string().trim().min(1, t('Nhập tên.')).max(80, t('Nhập tối đa 80 ký tự.')),
  minOrders: optionalWhole(),
})
export type GroupInput = z.output<typeof groupFormSchema>

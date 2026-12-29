import { m } from '../paraglide/messages'

/** The shop's terms, by the last part of their address. */
export const policyTitles = {
  'giao-hang': m.policy_delivery_title,
  'doi-tra': m.policy_returns_title,
  'thanh-toan': m.policy_payment_title,
  'bao-mat': m.policy_privacy_title,
  'dieu-kien': m.policy_terms_title,
}
export type Policy = keyof typeof policyTitles

export const isPolicy = (page: string): page is Policy => Object.hasOwn(policyTitles, page)

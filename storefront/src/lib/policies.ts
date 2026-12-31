import { m } from '../paraglide/messages'
import type { PageLink } from './shop'

/** The shop's terms, by the last part of their address. */
export const policies = {
  'giao-hang': { id: 'delivery', title: m.policy_delivery_title },
  'doi-tra': { id: 'returns', title: m.policy_returns_title },
  'thanh-toan': { id: 'payment', title: m.policy_payment_title },
  'bao-mat': { id: 'privacy', title: m.policy_privacy_title },
  'dieu-kien': { id: 'terms', title: m.policy_terms_title },
} as const satisfies Record<string, { id: PageLink['policy']; title: () => string }>
export type Policy = keyof typeof policies

export const isPolicy = (page: string): page is Policy => Object.hasOwn(policies, page)

/** The page that staff wrote in place of one of them. */
export const ownPolicy = (pages: ReadonlyArray<PageLink>, page: Policy) =>
  pages.find(({ policy }) => policy === policies[page].id)

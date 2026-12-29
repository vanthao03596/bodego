import { m } from '../paraglide/messages'
import { getLocale } from '../paraglide/runtime'
import type { Order, Shop } from './shop'

export type PaymentMethod = Shop['paymentMethods'][number]

/**
 * Whether a bank transfer has a code to scan: VietQR only knows đồng. Any other shop tells its
 * customers in its own words where to send the money.
 */
export const hasVietQR = ({ currency }: Pick<Shop, 'currency'>) => currency === 'VND'

/** Whether the shop waits for the money before it sends the order. */
export const isPrepaid = ({ paymentMethod }: Pick<Order, 'paymentMethod'>) =>
  paymentMethod === 'bank_transfer' || paymentMethod === 'online'

const ways: Record<PaymentMethod, () => string> = {
  cod: m.pay_by_cod,
  bank_transfer: m.pay_by_transfer,
  online: m.pay_by_card,
}

/** "Trả tiền khi nhận hàng hoặc chuyển khoản": all that the shop takes. */
export function payBy(methods: ReadonlyArray<PaymentMethod>) {
  const list = new Intl.ListFormat(getLocale(), { type: 'disjunction' })
  const text = list.format(methods.map((method) => ways[method]()))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

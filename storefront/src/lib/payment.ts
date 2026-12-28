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

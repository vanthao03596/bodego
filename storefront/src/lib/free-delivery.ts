import type { Cart } from './shop'

type Amounts = Pick<Cart, 'subtotal' | 'discountTotal' | 'shippingTotal'> & {
  lines: ReadonlyArray<{ discount: number }>
}

/**
 * How much more the customer has to buy for free delivery. `discountTotal` also has what a code takes off the delivery,
 * which can make it free by itself.
 */
export function untilFree(
  { subtotal, discountTotal, shippingTotal, lines }: Amounts,
  freeFrom: number,
) {
  const offGoods = lines.reduce((sum, { discount }) => sum + discount, 0)
  const delivery = shippingTotal - (discountTotal - offGoods)
  return delivery <= 0 ? 0 : Math.max(0, freeFrom - (subtotal - offGoods))
}

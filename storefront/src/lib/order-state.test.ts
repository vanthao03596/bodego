import { expect, it } from 'vitest'

import { orderState } from './order-state'
import type { Order } from './shop'

// Each parcel by the first letter of its state, "+" for what is still to be sent.
it.each([
  ['', 'preparing'],
  ['i', 'inTransit'],
  ['d', 'delivered'],
  ['r', 'refused'],
  ['i +', 'inTransit'],
  ['d +', 'partlyDelivered'],
  ['r +', 'preparing'],
  ['d i', 'inTransit'],
  ['d d', 'delivered'],
  ['d r', 'partlyDelivered'],
  ['r r', 'refused'],
])('an order in parcels "%s" is %s', (parcels, state) => {
  const statuses = { i: 'in_transit', d: 'delivered', r: 'refused' }
  const order = {
    cancelledAt: null,
    paymentMethod: 'cod',
    due: 100_000,
    shipped: parcels !== '' && !parcels.endsWith('+'),
    parcels: [...parcels.matchAll(/[idr]/g)].map(([one]) => ({
      status: statuses[one as keyof typeof statuses],
    })),
  } as Order
  expect(orderState(order)).toBe(state)
  expect(orderState({ ...order, cancelledAt: '2026-01-02' })).toBe('cancelled')
  // The shop sends nothing before the money is there.
  const prepaid = { ...order, paymentMethod: 'bank_transfer' }
  expect(orderState(prepaid)).toBe(state === 'preparing' ? 'transfer' : state)
})

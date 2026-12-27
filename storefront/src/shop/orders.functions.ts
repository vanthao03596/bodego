import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { z } from 'zod'

import { orderSchema } from '../lib/shop'
import { transferCode, transferNote } from '../lib/vietqr'
import { api, attempt, orNotFound } from '../server/api.server'
import { readBank } from '../server/env.server'

/** The order that a cart became, and how to pay for it by bank transfer. */
export const getOrder = createServerFn()
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    // A link that lost a letter on the way.
    if (!z.uuid().safeParse(data.id).success) throw notFound()
    setResponseHeader('cache-control', 'private, no-store')
    const order = await orNotFound(api(`/carts/${data.id}/order`, orderSchema))
    const bank = readBank()
    const transfer =
      bank && order.paymentMethod === 'bank_transfer' && order.due > 0 && !order.cancelledAt
        ? {
            bank: bank.name,
            account: bank.account,
            holder: bank.holder,
            amount: order.due,
            note: transferNote(order.number),
            code: transferCode({ ...bank, amount: order.due, note: transferNote(order.number) }),
          }
        : undefined
    return { order, transfer }
  })

export const findOrder = createServerFn({ method: 'POST' })
  .validator(z.object({ number: z.string().min(1).max(20), phone: z.string().min(1).max(30) }))
  .handler(({ data }) =>
    attempt(() => api('/orders/lookup', orderSchema, { method: 'POST', body: data })),
  )

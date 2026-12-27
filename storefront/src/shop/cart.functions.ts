import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { cartSchema, detailsSchema, orderSchema } from '../lib/shop'
import type { Cart, Result } from '../lib/shop'
import { api, attempt, isMissing } from '../server/api.server'
import { forgetCartId, keepCartId, readCartId } from '../server/cart-cookie.server'

/** Changes the visitor's cart. Without one there is nothing to change. */
async function change(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<Result<Cart>> {
  const id = readCartId()
  if (!id) {
    return { ok: false, status: 404, message: 'Giỏ hàng này không còn nữa. Hãy tải lại trang.' }
  }
  return attempt(() => api(`/carts/${id}${path}`, cartSchema, { method, body }))
}

/** The visitor's cart, or null if they never added anything or it was ordered. */
export const getCart = createServerFn().handler(async () => {
  const id = readCartId()
  if (!id) return null
  try {
    return await api(`/carts/${id}`, cartSchema)
  } catch (error) {
    // Products can still be looked at without a cart.
    if (isMissing(error)) forgetCartId()
    else console.error(error)
    return null
  }
})

const quantity = z.number().int().min(0).max(10)

export const addToCart = createServerFn({ method: 'POST' })
  .validator(z.object({ variantId: z.number().int(), quantity }))
  .handler(({ data }) =>
    attempt(async () => {
      const id = readCartId()
      if (id) {
        try {
          return await api(`/carts/${id}/lines`, cartSchema, { method: 'POST', body: data })
        } catch (error) {
          if (!isMissing(error)) throw error
        }
      }
      const cart = await api('/carts', cartSchema, { method: 'POST', body: data })
      keepCartId(cart.id)
      return cart
    }),
  )

export const setQuantity = createServerFn({ method: 'POST' })
  .validator(z.object({ line: z.number().int(), quantity }))
  .handler(({ data }) => change(`/lines/${data.line}`, 'PATCH', { quantity: data.quantity }))

export const saveDetails = createServerFn({ method: 'POST' })
  .validator(detailsSchema)
  .handler(({ data }) => change('/details', 'PUT', data))

export const applyCode = createServerFn({ method: 'POST' })
  .validator(z.object({ code: z.string().trim().min(1).max(100) }))
  .handler(({ data }) => change('/codes', 'POST', data))

export const dropCode = createServerFn({ method: 'POST' })
  .validator(z.object({ code: z.string().min(1).max(100) }))
  .handler(({ data }) => change(`/codes/${encodeURIComponent(data.code)}`, 'DELETE'))

/** Orders what is in the cart. The answer is the order page's address. */
export const placeOrder = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      details: detailsSchema,
      paymentMethod: z.enum(['cod', 'bank_transfer']),
      total: z.number().int(),
    }),
  )
  .handler(async ({ data }): Promise<Result<string>> => {
    const id = readCartId()
    if (!id) return { ok: false, status: 404, message: 'Giỏ hàng này không còn nữa.' }
    const result = await attempt(() =>
      api(`/carts/${id}/order`, orderSchema, { method: 'POST', body: data }),
    )
    if (!result.ok) return result
    forgetCartId()
    return { ok: true, value: id }
  })

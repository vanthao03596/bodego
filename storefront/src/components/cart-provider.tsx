import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import type { Cart, Details, Refusal, Result } from '../lib/shop'
import {
  addToCart,
  applyCode,
  dropCode,
  getCart,
  saveDetails,
  setQuantity,
} from '../shop/cart.functions'

interface CartState {
  cart: Cart | null
  /** What the shop changed in the cart by itself. Stays until the customer changes it. */
  notice: string
  /** True while a change is on its way to the server. */
  busy: boolean
  open: boolean
  setOpen: (open: boolean) => void
  add: (variantId: number, quantity: number) => Promise<Refusal | undefined>
  setLine: (line: number, quantity: number) => Promise<Refusal | undefined>
  apply: (code: string) => Promise<Refusal | undefined>
  drop: (code: string) => Promise<Refusal | undefined>
  save: (details: Details) => Promise<Refusal | undefined>
  /** Reads it again, for example when a price changed in the meantime. */
  refresh: () => Promise<void>
  /** The cart became an order. */
  clear: () => void
  /** The cart after every change that is still on its way. */
  settle: () => Promise<Cart | null>
}

const CartContext = createContext<CartState | undefined>(undefined)

export function useCart() {
  const state = useContext(CartContext)
  if (!state) throw new Error('useCart needs a CartProvider')
  return state
}

const unreachable: Refusal = {
  ok: false,
  status: 0,
  message: 'Chưa kết nối được. Kiểm tra mạng rồi thử lại.',
}

export function CartProvider({ initial, children }: { initial: Cart | null; children: ReactNode }) {
  const [cart, setShown] = useState(initial)
  const [notice, setNotice] = useState(initial?.notice ?? '')
  const latest = useRef(initial)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(0)
  // One change at a time, so that quick taps can't arrive in another order.
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const setCart = useCallback((next: Cart | null) => {
    latest.current = next
    setShown(next)
    if (next?.notice) setNotice(next.notice)
  }, [])

  const run = useCallback(
    (change: () => Promise<Result<Cart>>, quiet = false) => {
      if (!quiet) setNotice('')
      setPending((count) => count + 1)
      const step = queue.current.then(async () => {
        try {
          const result = await change()
          if (result.ok) {
            setCart(result.value)
            return undefined
          }
          if (result.status === 404) setCart(await getCart())
          return result
        } catch {
          return unreachable
        } finally {
          setPending((count) => count - 1)
        }
      })
      queue.current = step
      return step
    },
    [setCart],
  )

  const actions = useMemo(
    () => ({
      setOpen,
      add: (variantId: number, quantity: number) =>
        run(() => addToCart({ data: { variantId, quantity } })),
      setLine: (line: number, quantity: number) =>
        run(() => setQuantity({ data: { line, quantity } })),
      apply: (code: string) => run(() => applyCode({ data: { code } })),
      drop: (code: string) => run(() => dropCode({ data: { code } })),
      save: (details: Details) => run(() => saveDetails({ data: details }), true),
      refresh: async () => {
        await queue.current
        setCart(await getCart())
      },
      clear: () => setCart(null),
      settle: async () => {
        await queue.current
        return latest.current
      },
    }),
    [run, setCart],
  )

  const state = useMemo(
    () => ({ cart, notice, open, busy: pending > 0, ...actions }),
    [cart, notice, open, pending, actions],
  )
  return <CartContext value={state}>{children}</CartContext>
}

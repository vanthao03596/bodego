import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { lineChanges } from '../lib/line-changes'
import type { Asked } from '../lib/line-changes'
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
  /** Quantities that were tapped and that the shop hasn't answered yet. */
  asked: Asked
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
  /** Keeps what was typed at the checkout, and says what can't be right. */
  save: (details: Details) => Promise<Cart['problems']>
  /** Reads it again, for example when a price changed in the meantime. */
  refresh: () => Promise<void>
  /** The cart became an order. */
  clear: () => void
  /**
   * The cart after every change that is still on its way. Throws if a change got lost and the shop
   * can't be asked what became of it.
   */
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
  const [asked, setAsked] = useState<Asked>(new Map())
  const [change] = useState(() => lineChanges<Refusal>(setAsked))
  /** A change got no answer: the shop may have made it all the same. */
  const unsure = useRef(false)
  const closed = useRef(0)
  // One change at a time, so that quick taps can't arrive in another order.
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const setCart = useCallback((next: Cart | null) => {
    latest.current = next
    unsure.current = false
    setShown(next)
    if (next?.notice) setNotice(next.notice)
  }, [])

  /** What the shop has now. Keeps the cart on screen if the shop can't say. */
  const reread = useCallback(async () => {
    const now = await getCart()
    if (now) setCart(now)
  }, [setCart])

  const run = useCallback(
    (send: () => Promise<Result<Cart>>, quiet = false) => {
      if (!quiet) setNotice('')
      setPending((count) => count + 1)
      const step = queue.current.then(async () => {
        try {
          const result = await send()
          if (result.ok) {
            setCart(result.value)
            return undefined
          }
          if (result.status === 404) setCart(await getCart())
          if (result.status >= 500) unsure.current = true
          return result
        } catch {
          unsure.current = true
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
      setOpen: (next: boolean) => {
        if (!next) closed.current++
        setOpen(next)
      },
      add: (variantId: number, quantity: number) =>
        run(() => addToCart({ data: { variantId, quantity } })),
      setLine: async (line: number, quantity: number) => {
        const before = closed.current
        const find = () => latest.current?.lines.find((one) => one.id === line)
        const title = find()?.title
        const refusal = await change(line, quantity, (last) =>
          run(async () => {
            const result = await setQuantity({ data: { line, quantity: last() } })
            // The stock changed, or another tab changed the cart.
            if (!result.ok && result.status === 409) await reread()
            return result
          }),
        )
        // Nobody sees it beside the line any more, for example because they went on to order.
        if (refusal && (closed.current !== before || !find())) {
          setNotice(`${title}: ${refusal.message}`)
        }
        return refusal
      },
      apply: (code: string) => run(() => applyCode({ data: { code } })),
      drop: (code: string) => run(() => dropCode({ data: { code } })),
      save: async (details: Details) => {
        let problems: Cart['problems'] = []
        await run(async () => {
          const result = await saveDetails({ data: details })
          if (result.ok) problems = result.value.problems
          return result
        }, true)
        return problems
      },
      refresh: async () => {
        await queue.current
        setCart(await getCart())
      },
      clear: () => setCart(null),
      settle: async () => {
        await queue.current
        if (unsure.current) await reread()
        return latest.current
      },
    }),
    [run, setCart, reread, change],
  )

  const state = useMemo(
    () => ({ cart, asked, notice, open, busy: pending > 0, ...actions }),
    [cart, asked, notice, open, pending, actions],
  )
  return <CartContext value={state}>{children}</CartContext>
}

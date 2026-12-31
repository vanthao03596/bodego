import { Link, useRouter } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from '@ui-sdk/react/drawer'
import { useEffect, useState } from 'react'

import { untilFree } from '../lib/free-delivery'
import type { Cart, CartLine } from '../lib/shop'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { ButtonLink, iconLook } from './button'
import { useCart } from './cart-provider'
import { CloseIcon, MinusIcon, PlusIcon } from './icons'
import { Photo } from './photo'
import { useSheetSide } from './use-sheet-side'

export function CartDrawer() {
  const { cart, notice, open, setOpen, busy } = useCart()
  const side = useSheetSide('right')
  const lines = cart?.lines ?? []
  usePreparedCheckout(open && lines.length > 0)
  return (
    <Drawer open={open} onOpenChange={setOpen} side={side}>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" className="outline-none">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 md:px-6">
          <DrawerTitle className="heading text-2xl">
            {m.cart_title()}
            {cart && cart.count > 0 && ` (${cart.count})`}
          </DrawerTitle>
          <DrawerClose aria-label={m.cart_close()} className={`${iconLook} -mr-2.5`}>
            <CloseIcon />
          </DrawerClose>
        </div>
        {notice && (
          <p role="status" className="mx-4 mb-3 rounded-md bg-tile p-3 text-sm md:mx-6">
            {notice}
          </p>
        )}
        {cart && lines.length > 0 ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 md:px-6">
              <div className={worksOut} data-busy={busy || undefined}>
                <FreeShipping cart={cart} />
              </div>
              <ul className="mt-5 flex flex-col gap-5">
                {lines.map((line) => (
                  <Line key={line.id} line={line} />
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-3 border-t border-border px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:px-6">
              <div className={worksOut} data-busy={busy || undefined}>
                <Totals cart={cart} label={m.cart_total()} />
              </div>
              <ButtonLink to="/dat-hang" onClick={() => setOpen(false)}>
                {m.cart_order()}
              </ButtonLink>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-start gap-4 px-4 pt-2 pb-8 md:px-6">
            <p className="text-muted-foreground">{m.cart_empty()}</p>
            <ButtonLink to="/san-pham" onClick={() => setOpen(false)}>
              {m.see_products()}
            </ButtonLink>
          </div>
        )}
      </DrawerContent>
    </Drawer>
  )
}

/** Loads the code of the checkout page while the customer looks at the cart. It has no data to load. */
function usePreparedCheckout(likely: boolean) {
  const router = useRouter()
  useEffect(() => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
    if (likely && !connection?.saveData) void router.preloadRoute({ to: '/dat-hang' })
  }, [likely, router])
}

/** How much more makes the chosen delivery free. */
function FreeShipping({ cart }: { cart: Cart }) {
  const { formatMoney } = useMoney()
  if (cart.freeFrom === null || cart.freeFrom === 0) return null
  const left = untilFree(cart, cart.freeFrom)
  return (
    <div className="rounded-md bg-primary-subtle p-3 text-sm">
      <p className="font-medium">
        {left > 0 ? m.cart_until_free({ amount: formatMoney(left) }) : m.cart_is_free()}
      </p>
      <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/10">
        <div
          className="h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${1 - left / cart.freeFrom})` }}
        />
      </div>
    </div>
  )
}

function Line({ line }: { line: CartLine }) {
  const { formatMoney } = useMoney()
  const { setLine, setOpen, busy, asked } = useCart()
  const [problem, setProblem] = useState<string>()
  const change = async (quantity: number) => {
    setProblem(undefined)
    setProblem((await setLine(line.id, quantity))?.message)
  }
  const quantity = asked.get(line.id) ?? line.quantity
  const leaving = quantity === 0
  const short = line.available < quantity
  return (
    <li
      className={`grid grid-cols-[5.25rem_minmax(0,1fr)] gap-3.5 ${worksOut}`}
      data-busy={leaving || undefined}
    >
      <Link
        to="/san-pham/$handle"
        params={{ handle: line.handle }}
        search={{ v: line.variantId }}
        state={{ product: line }}
        onClick={() => setOpen(false)}
        tabIndex={-1}
        aria-hidden="true"
        className="aspect-4/5 overflow-hidden rounded-md bg-tile"
      >
        <Photo id={line.imageId} alt="" size="thumb" />
      </Link>
      <div className="flex min-w-0 flex-col justify-between gap-2">
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <Link
              to="/san-pham/$handle"
              params={{ handle: line.handle }}
              search={{ v: line.variantId }}
              state={{ product: line }}
              onClick={() => setOpen(false)}
              className="line-clamp-3 font-medium hover:underline"
            >
              {line.title}
            </Link>
            {line.variantTitle && (
              <p className="text-sm text-muted-foreground">{line.variantTitle}</p>
            )}
          </div>
          <div
            className={`shrink-0 text-right whitespace-nowrap tabular-nums ${worksOut}`}
            data-busy={busy || undefined}
          >
            <p className="font-medium">
              {formatMoney(line.unitPrice * line.quantity - line.discount)}
            </p>
            {line.discount > 0 && (
              <s className="text-sm text-muted-foreground">
                {formatMoney(line.unitPrice * line.quantity)}
              </s>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div
            role="group"
            aria-label={m.cart_quantity_of({ title: line.title })}
            className="flex items-center rounded-button border border-input"
          >
            <button
              type="button"
              aria-label={m.cart_less()}
              disabled={quantity <= 1}
              onClick={() => change(quantity - 1)}
              className={stepLook}
            >
              <MinusIcon width={18} height={18} />
            </button>
            <span aria-live="polite" className="min-w-8 text-center font-medium tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              aria-label={m.cart_more()}
              disabled={leaving || quantity >= line.available}
              onClick={() => change(quantity + 1)}
              className={stepLook}
            >
              <PlusIcon width={18} height={18} />
            </button>
          </div>
          <button
            type="button"
            disabled={leaving}
            aria-label={m.cart_remove_line({ title: line.title })}
            onClick={() => change(0)}
            className="min-h-11 pressable px-1 text-sm text-muted-foreground underline hover:text-foreground"
          >
            {m.cart_remove()}
          </button>
        </div>
        {(problem ?? short) && (
          <p role="alert" className="text-sm text-sale">
            {problem ??
              (line.available ? m.cart_only_left({ count: line.available }) : m.cart_sold_out())}
          </p>
        )}
      </div>
    </li>
  )
}

/** Grey while the shop works it out. */
export const worksOut = 'transition-opacity data-busy:opacity-60'

const stepLook =
  'inline-flex size-11 items-center justify-center rounded-button pressable [--pressed:0.9] hover:bg-foreground/8 active:bg-foreground/15 disabled:text-input disabled:hover:bg-transparent'

export function Totals({ cart, label }: { cart: Cart; label: string }) {
  const { formatMoney, formatFee } = useMoney()
  const { taxName } = useShop().shop
  const chosen = cart.shipping.find((way) => way.id === cart.shippingId)
  return (
    <dl className="flex flex-col gap-1.5">
      <Row name={m.subtotal()} value={formatMoney(cart.subtotal)} />
      {cart.discountTotal > 0 && (
        <Row
          name={cart.codes.length > 0 ? `${m.discount()} (${cart.codes.join(', ')})` : m.discount()}
          value={`-${formatMoney(cart.discountTotal)}`}
        />
      )}
      {chosen && <Row name={m.delivery()} value={formatFee(cart.shippingTotal)} />}
      {cart.taxTotal > 0 && !cart.taxIncluded && (
        <Row name={m.tax({ name: taxName })} value={formatMoney(cart.taxTotal)} />
      )}
      <Row name={label} value={formatMoney(cart.total)} strong />
      <TaxIncluded of={cart} />
    </dl>
  )
}

/** The tax that is part of the total. */
export function TaxIncluded({ of }: { of: Pick<Cart, 'taxTotal' | 'taxIncluded'> }) {
  const { formatMoney } = useMoney()
  const { taxName } = useShop().shop
  if (!of.taxIncluded || of.taxTotal === 0) return null
  return (
    <div className="flex justify-end gap-1 text-sm text-muted-foreground">
      <dt>{m.tax_included({ name: taxName })}</dt>
      <dd>{formatMoney(of.taxTotal)}</dd>
    </div>
  )
}

export function Row({ name, value, strong }: { name: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'pt-1 text-lg font-medium' : ''}`}>
      <dt>{name}</dt>
      <dd className="shrink-0 whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  )
}

import { createFileRoute } from '@tanstack/react-router'
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { z } from 'zod'

import { Button, buttonLook } from '../components/button'
import { ChatIcon } from '../components/icons'
import { OrderReturns } from '../components/order-returns'
import {
  OrderAddress,
  OrderItems,
  OrderTimeline,
  orderState,
  useOrderArrival,
} from '../components/order-view'
import { phoneProblem } from '../lib/format'
import { pageHead } from '../lib/head'
import type { Order, ReturnRequest } from '../lib/shop'
import { useShop } from '../lib/use-shop'
import { askReturnOfFound, findOrder } from '../shop/orders.functions'

export const Route = createFileRoute('/tra-cuu-don')({
  // The order's number, for links. A phone number has no place in an address.
  validateSearch: z.object({ ma: z.coerce.string().max(20).optional().catch(undefined) }),
  head: ({ matches }) =>
    pageHead(matches, { title: 'Tra cứu đơn hàng', path: '/tra-cuu-don', hidden: true }),
  component: LookupPage,
})

function LookupPage() {
  const { shop } = useShop()
  const { ma } = Route.useSearch()
  const [number, setNumber] = useState(ma ?? '')
  const [phone, setPhone] = useState('')
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState<string>()
  /** With what it was found by: the fields can say something else by now. */
  const [found, setFound] = useState<{ order: Order; by: { number: string; phone: string } }>()

  const numberError = tried && !number.trim() ? 'Nhập mã đơn, ví dụ 1142.' : undefined
  const phoneError = tried
    ? phone.trim()
      ? phoneProblem(phone, shop.country)
      : 'Nhập số điện thoại lúc đặt hàng.'
    : undefined

  const find = async () => {
    setTried(true)
    setProblem(undefined)
    if (!number.trim() || phoneProblem(phone, shop.country)) return
    try {
      const by = { number, phone }
      const result = await findOrder({ data: by })
      setFound(result.ok ? { order: result.value, by } : undefined)
      if (!result.ok) setProblem(result.message)
    } catch {
      setProblem('Chưa kết nối được. Kiểm tra mạng rồi thử lại.')
    }
  }

  const ask = async (request: ReturnRequest) => {
    if (!found) return undefined
    const { by } = found
    const result = await askReturnOfFound({ data: { ...by, request } })
    // After a refusal, something about the order changed.
    const now = result.ok ? result : await findOrder({ data: by })
    if (now.ok) setFound({ order: now.value, by })
    return result.ok ? undefined : result
  }

  return (
    <main className="shell flex max-w-2xl flex-col gap-7 pt-7 pb-12 md:pt-12">
      <h1 className="text-3xl font-extrabold">Tra cứu đơn hàng</h1>
      <form
        noValidate
        className="flex flex-col gap-3.5"
        onSubmit={(event) => {
          event.preventDefault()
          void find()
        }}
      >
        <Field invalid={numberError !== undefined}>
          <FieldLabel>Mã đơn</FieldLabel>
          <Input
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={number}
            onChange={(event) => setNumber(event.target.value)}
          />
          <FieldError match>{numberError}</FieldError>
        </Field>
        <Field invalid={phoneError !== undefined}>
          <FieldLabel>Số điện thoại đặt hàng</FieldLabel>
          <Input
            type="tel"
            autoComplete="tel"
            maxLength={30}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <FieldError match>{phoneError}</FieldError>
        </Field>
        <Button type="button" onClick={find}>
          Xem đơn hàng
        </Button>
        {/* Lets Enter send the form: the button above keeps itself busy. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        <p role="alert" className="font-semibold text-sale empty:hidden">
          {problem}
        </p>
      </form>
      {found && <Found order={found.order} ask={ask} />}
    </main>
  )
}

function Found({ order, ask }: ComponentProps<typeof OrderReturns>) {
  const { site } = useShop()
  const state = orderState(order)
  const when = useOrderArrival(order)
  return (
    <section className="flex flex-col gap-6 border-t border-border pt-7" aria-live="polite">
      <div>
        <h2 className="text-xl font-extrabold">
          Đơn {order.number} {state}
        </h2>
        {when && (state === 'đang giao' || state === 'đang được chuẩn bị') && (
          <p className="text-muted-foreground">Nhận khoảng {when}</p>
        )}
      </div>
      <OrderTimeline order={order} />
      <OrderReturns order={order} ask={ask} />
      <OrderItems order={order} />
      <OrderAddress address={order.address} />
      {site.zalo && (
        <a href={site.zalo} className={buttonLook('outline')}>
          <ChatIcon width={20} height={20} />
          Nhắn Zalo cho shop
        </a>
      )}
    </section>
  )
}

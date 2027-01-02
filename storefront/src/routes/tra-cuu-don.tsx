import { createFileRoute } from '@tanstack/react-router'
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { z } from 'zod'

import { Button, buttonLook } from '../components/button'
import { ChatIcon } from '../components/icons'
import { OrderReturns } from '../components/order-returns'
import { OrderReviews } from '../components/order-reviews'
import { OrderAddress, OrderItems, OrderTimeline, useOrderArrival } from '../components/order-view'
import { orderState, orderStateText } from '../lib/order-state'
import { phoneProblem } from '../lib/format'
import { pageHead } from '../lib/head'
import type { Order, ReturnRequest } from '../lib/shop'
import { useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { askReturnOfFound, findOrder } from '../shop/orders.functions'

export const Route = createFileRoute('/tra-cuu-don')({
  // The order's number, for links. A phone number has no place in an address.
  validateSearch: z.object({ ma: z.coerce.string().max(20).optional().catch(undefined) }),
  head: ({ matches }) =>
    pageHead(matches, { title: m.track_order(), path: '/tra-cuu-don', hidden: true }),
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

  const numberError = tried && !number.trim() ? m.lookup_number_missing() : undefined
  const phoneError = tried
    ? phone.trim()
      ? phoneProblem(phone, shop.country)
      : m.lookup_phone_missing()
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
      setProblem(m.offline())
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
      <h1 className="text-3xl">{m.track_order()}</h1>
      <form
        noValidate
        className="fields flex flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          void find()
        }}
      >
        <Field invalid={numberError !== undefined}>
          <FieldLabel>{m.lookup_number()}</FieldLabel>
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
          <FieldLabel>{m.lookup_phone()}</FieldLabel>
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
          {m.lookup_find()}
        </Button>
        {/* Lets Enter send the form: the button above keeps itself busy. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        <p role="alert" className="font-medium text-sale empty:hidden">
          {problem}
        </p>
      </form>
      {found && (
        <Found {...found} ask={ask} onSent={(order) => setFound({ order, by: found.by })} />
      )}
    </main>
  )
}

function Found({
  order,
  by,
  ask,
  onSent,
}: ComponentProps<typeof OrderReturns> & ComponentProps<typeof OrderReviews>) {
  const { site } = useShop()
  const state = orderState(order)
  const when = useOrderArrival(order)
  return (
    <section className="flex flex-col gap-6 border-t border-border pt-7" aria-live="polite">
      <div>
        <h2 className="heading text-2xl">{orderStateText(order)}</h2>
        {when && (state === 'inTransit' || state === 'preparing') && (
          <p className="text-muted-foreground">{m.arrives({ when })}</p>
        )}
      </div>
      <OrderTimeline order={order} />
      <OrderReviews order={order} by={by} onSent={onSent} />
      <OrderReturns order={order} ask={ask} />
      <OrderItems order={order} />
      <OrderAddress address={order.address} />
      {site.zalo && (
        <a href={site.zalo} className={buttonLook('outline')}>
          <ChatIcon width={20} height={20} />
          {m.chat_on_zalo()}
        </a>
      )}
    </section>
  )
}

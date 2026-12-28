import { useState } from 'react'

import { Button } from '../../../components/button'
import type { Order } from '../../../lib/shop'
import { useDates, useMoney } from '../../../lib/use-shop'
import { m } from '../../../messages'
import { openPayment } from '../../../shop/orders.functions'

/** Leads to the page where the customer pays: right after ordering, or when they come back to it. */
export function PayOnline({ id, order }: { id: string; order: Order }) {
  const { formatMoment } = useDates()
  const { formatMoney } = useMoney()
  const [problem, setProblem] = useState<string>()

  const pay = async () => {
    setProblem(undefined)
    try {
      const page = await openPayment({ data: { id } })
      if (!page.ok) {
        setProblem(page.message)
        return
      }
      window.location.assign(page.value)
      // The button stays busy until the browser has left.
      await new Promise((done) => setTimeout(done, 10_000))
    } catch {
      setProblem(m.offline)
    }
  }

  return (
    <>
      <div>
        <h1 className="text-3xl leading-tight font-extrabold">
          {m.payment.title(formatMoney(order.due), order.number)}
        </h1>
        <p className="mt-2">{m.payment.hint}</p>
      </div>
      <Button onClick={pay} className="w-full">
        {m.payment.pay(formatMoney(order.due))}
      </Button>
      <p role="alert" className="font-semibold text-sale empty:hidden">
        {problem}
      </p>
      {order.payBy && (
        <p className="rounded-md bg-tile p-3.5">
          {m.payment.deadline(
            <strong className="font-semibold">{formatMoment(order.payBy)}</strong>,
          )}
        </p>
      )}
    </>
  )
}

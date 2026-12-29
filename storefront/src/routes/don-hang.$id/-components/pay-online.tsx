import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { useState } from 'react'

import { Button } from '../../../components/button'
import { strong } from '../../../components/strong'
import type { Order } from '../../../lib/shop'
import { useDates, useMoney } from '../../../lib/use-shop'
import { m } from '../../../paraglide/messages'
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
      setProblem(m.offline())
    }
  }

  return (
    <>
      <div>
        <h1 className="text-3xl leading-tight font-extrabold">
          {m.payment_title({ amount: formatMoney(order.due), number: order.number })}
        </h1>
        <p className="mt-2">{m.payment_hint()}</p>
      </div>
      <Button onClick={pay} className="w-full">
        {m.payment_pay({ amount: formatMoney(order.due) })}
      </Button>
      <p role="alert" className="font-semibold text-sale empty:hidden">
        {problem}
      </p>
      {order.payBy && (
        <p className="rounded-md bg-tile p-3.5">
          <ParaglideMessage
            message={m.payment_deadline}
            inputs={{ by: formatMoment(order.payBy) }}
            markup={{ strong }}
          />
        </p>
      )}
    </>
  )
}

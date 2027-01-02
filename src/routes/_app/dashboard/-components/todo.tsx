import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { Card, CardHeader } from '../../../../components/ui'
import type { DashboardTodo } from '../../../../features/dashboard/model'
import type { OrderNeed } from '../../../../features/orders/model'
import { counted, formatCount, formatDayShort } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

/** What's waiting right now, whatever the period below. */
export function Todo({ todo: { orders, stock, reviews } }: { todo: DashboardTodo }) {
  const items: Array<TodoItemProps> = []
  if (orders) {
    items.push(
      {
        label: m.dashboard_orders_to_ship(),
        count: orders.toShip,
        link: needing('shipping'),
        urgent: [
          {
            count: orders.lateToShip,
            text: m.dashboard_from_or_earlier({
              count: counted(orders.lateToShip),
              date: formatDayShort(orders.lateUntil),
            }),
            link: { to: '/orders', search: { needs: 'shipping', to: orders.lateUntil } },
          },
        ],
      },
      {
        label: m.dashboard_orders_to_collect_payment_for(),
        count: orders.unpaid,
        amount: orders.unpaidAmount,
        link: needing('payment'),
        urgent: [
          {
            count: orders.deliveredUnpaid,
            text: m.dashboard_count_delivered_amount({
              count: counted(orders.deliveredUnpaid),
              amount: formatMoney(orders.deliveredUnpaidAmount),
            }),
            link: { to: '/orders', search: { needs: 'payment', delivery: 'delivered' } },
          },
        ],
      },
      {
        label: m.dashboard_customers_to_refund(),
        count: orders.owed,
        amount: orders.owedAmount,
        link: needing('refund'),
      },
      {
        label: m.dashboard_orders_being_returned(),
        count: orders.openReturns,
        link: needing('return'),
        urgent: [
          {
            count: orders.askedReturns,
            text: m.dashboard_to_approve({ count: counted(orders.askedReturns) }),
            link: needing('answer'),
          },
          {
            count: orders.refusedReturns,
            text: m.dashboard_refused({ count: counted(orders.refusedReturns) }),
            link: { to: '/orders', search: { needs: 'return', delivery: 'refused' } },
          },
        ],
      },
      {
        label: m.abandoned_carts(),
        count: orders.abandonedCarts,
        amount: orders.abandonedAmount,
        link: { to: '/drafts', search: { kind: 'abandoned' } },
      },
    )
    // Most shops never have any.
    if (orders.unmatchedTransfers > 0) {
      items.push({
        label: m.dashboard_transfers_without_order(),
        count: orders.unmatchedTransfers,
        amount: orders.unmatchedAmount,
        link: { to: '/bank-transfers', search: { state: 'waiting' } },
      })
    }
  }
  if (stock) {
    items.push({
      label: m.dashboard_low_or_out_of_stock(),
      count: stock.low,
      link: { to: '/inventory', search: { low: 'true' } },
    })
  }
  // Not every shop has any.
  if (reviews) {
    items.push({
      label: m.dashboard_reviews_to_answer(),
      count: reviews,
      link: { to: '/reviews', search: {} },
    })
  }
  if (items.length === 0) return null
  return (
    <Card>
      <CardHeader title={m.to_do()} />
      <ul className="grid px-2 pt-2 pb-2 lg:grid-cols-[repeat(auto-fit,minmax(22%,1fr))] lg:pt-1 lg:pb-3 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none">
        {items.map((item) => (
          <TodoItem key={item.label} {...item} />
        ))}
      </ul>
    </Card>
  )
}

type TodoLink = Pick<LinkProps, 'to' | 'search'>

interface TodoItemProps {
  label: string
  count: number
  amount?: number
  link: TodoLink
  /** The parts of them that can't wait. */
  urgent?: Array<{ count: number; text: string; link: TodoLink }>
}

function TodoItem({ label, count, amount, link, urgent = [] }: TodoItemProps) {
  return (
    <li
      className={cn(
        'relative flex min-h-touch items-center justify-between gap-4 rounded-md px-3 py-1.5 text-sm hover:bg-muted/50',
        'lg:flex-col-reverse lg:items-start lg:justify-end lg:gap-1 lg:py-2',
        // Nothing to do here, so it steps back.
        count === 0 && 'text-muted-foreground',
      )}
    >
      <div>
        <Link {...link} className="after:absolute after:inset-0 after:rounded-md">
          {label}
        </Link>
        {amount !== undefined && count > 0 && (
          <span className="block text-muted-foreground">{formatMoney(amount)}</span>
        )}
        {urgent
          .filter((part) => part.count > 0)
          .map((part) => (
            <Link
              key={part.text}
              {...part.link}
              className="relative block font-medium text-warning hover:underline pointer-coarse:py-2"
            >
              {part.text}
            </Link>
          ))}
      </div>
      <span className={cn('text-lg tabular-nums lg:text-2xl', count > 0 && 'font-semibold')}>
        {formatCount(count)}
      </span>
    </li>
  )
}

const needing = (needs: OrderNeed) => ({ to: '/orders', search: { needs } }) as const

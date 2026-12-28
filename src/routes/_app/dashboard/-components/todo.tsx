import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { Card, CardHeader } from '../../../../components/ui'
import type { DashboardTodo } from '../../../../features/dashboard/model'
import type { OrderNeed } from '../../../../features/orders/model'
import { formatCount, formatDayShort } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'

/** What's waiting right now, whatever the period below. */
export function Todo({ todo: { orders, stock } }: { todo: DashboardTodo }) {
  const items: Array<TodoItemProps> = []
  if (orders) {
    items.push(
      {
        label: 'Đơn chờ giao',
        count: orders.toShip,
        link: needing('shipping'),
        urgent: [
          {
            count: orders.lateToShip,
            text: `${formatCount(orders.lateToShip)} đơn từ ${formatDayShort(orders.lateUntil)} về trước`,
            link: { to: '/orders', search: { needs: 'shipping', to: orders.lateUntil } },
          },
        ],
      },
      {
        label: 'Đơn chờ thu tiền',
        count: orders.unpaid,
        amount: orders.unpaidAmount,
        link: needing('payment'),
        urgent: [
          {
            count: orders.deliveredUnpaid,
            text: `${formatCount(orders.deliveredUnpaid)} đơn đã giao: ${formatMoney(orders.deliveredUnpaidAmount)}`,
            link: { to: '/orders', search: { needs: 'payment', delivery: 'delivered' } },
          },
        ],
      },
      {
        label: 'Khách chờ hoàn tiền',
        count: orders.owed,
        amount: orders.owedAmount,
        link: needing('refund'),
      },
      {
        label: 'Đơn đang trả hàng',
        count: orders.openReturns,
        link: needing('return'),
        urgent: [
          {
            count: orders.askedReturns,
            text: `${formatCount(orders.askedReturns)} đơn chờ duyệt`,
            link: needing('answer'),
          },
          {
            count: orders.refusedReturns,
            text: `${formatCount(orders.refusedReturns)} đơn khách không nhận`,
            link: { to: '/orders', search: { needs: 'return', delivery: 'refused' } },
          },
        ],
      },
      {
        label: 'Giỏ hàng bỏ dở',
        count: orders.abandonedCarts,
        amount: orders.abandonedAmount,
        link: { to: '/drafts', search: { kind: 'abandoned' } },
      },
    )
  }
  if (stock) {
    items.push({
      label: 'Sắp hết hoặc hết hàng',
      count: stock.low,
      link: { to: '/inventory', search: { low: 'true' } },
    })
  }
  if (items.length === 0) return null
  return (
    <Card>
      <CardHeader title="Việc cần làm" />
      <ul className="grid px-2 pt-2 pb-2 lg:auto-cols-fr lg:grid-flow-col lg:pt-1 lg:pb-3">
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

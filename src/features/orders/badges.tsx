import { Badge } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { financialBadge, fulfillmentBadge, returnBadge } from './model'
import type { OrderRow } from './model'

const show = ([label, tone]: readonly [string, BadgeTone]) => <Badge tone={tone}>{label}</Badge>

export const FinancialBadge = ({ status }: { status: string }) => show(financialBadge(status))
export const FulfillmentBadge = ({ status }: { status: string }) => show(fulfillmentBadge(status))
export function ReturnBadge({ status }: { status: string }) {
  const badge = returnBadge(status)
  return badge ? show(badge) : null
}

/** Everything about where an order stands, for a table cell. */
export function OrderStatus({ order }: { order: OrderRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {order.cancelledAt ? (
        <Badge tone="red">Đã hủy</Badge>
      ) : (
        <>
          <FinancialBadge status={order.financialStatus} />
          <FulfillmentBadge status={order.fulfillmentStatus} />
        </>
      )}
      <ReturnBadge status={order.returnStatus} />
    </span>
  )
}

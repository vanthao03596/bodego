import { Badge } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { deliveryBadge, financialBadge, fulfillmentBadge, returnBadge } from './model'
import type { OrderRow } from './model'
import { t } from '../../lib/text'

const show = ([label, tone]: readonly [string, BadgeTone]) => <Badge tone={tone}>{label}</Badge>

export const FinancialBadge = ({ status }: { status: string }) => show(financialBadge(status))
export const DeliveryBadge = ({ status }: { status: string }) => show(deliveryBadge(status))

/** Whether it has shipped, and once all of it has, whether it arrived. */
export function FulfillmentBadge({
  order: { fulfillmentStatus, deliveryStatus },
}: {
  order: Pick<OrderRow, 'fulfillmentStatus' | 'deliveryStatus'>
}) {
  return fulfillmentStatus === 'fulfilled' && deliveryStatus !== null ? (
    <DeliveryBadge status={deliveryStatus} />
  ) : (
    show(fulfillmentBadge(fulfillmentStatus))
  )
}
export function ReturnBadge({ status }: { status: string }) {
  const badge = returnBadge(status)
  return badge ? show(badge) : null
}

/** Everything about where an order stands, for a table cell. */
export function OrderStatus({ order }: { order: OrderRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {order.cancelledAt ? (
        <Badge tone="red">{t('Đã hủy')}</Badge>
      ) : (
        <>
          <FinancialBadge status={order.financialStatus} />
          <FulfillmentBadge order={order} />
        </>
      )}
      <ReturnBadge status={order.returnStatus} />
    </span>
  )
}

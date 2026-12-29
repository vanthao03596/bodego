import type { DashboardSummary } from '../../../../features/dashboard/model'
import { counted, formatShare } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

/** How the net sales come about, and what customers paid on top of them. */
export function Breakdown({
  summary: { sales, profit, breakdown },
}: {
  summary: DashboardSummary
}) {
  const { goods, discounts, returns, shipping, tax, adjustments, total } = breakdown
  const margin = profit && profit.sales > 0 ? formatShare(profit.current / profit.sales) : undefined
  return (
    <dl className="px-card pt-2 pb-4 text-sm">
      <Amount label={m.gross_sales()} value={goods} />
      <Amount label={m.discount()} value={-discounts} />
      <Amount label={m.dashboard_returned_or_removed_from_orders()} value={-returns} />
      <Amount label={m.net_sales()} value={sales.current} sum />
      {profit && (
        <>
          <Amount label={m.cost()} value={profit.current - profit.sales} />
          {profit.unknownCost > 0 && (
            <Amount
              label={m.dashboard_orders_without_cost_left_out({
                count: counted(profit.unknownCost),
              })}
              value={profit.sales - sales.current}
            />
          )}
          <Amount
            label={m.gross_profit()}
            hint={margin && m.dashboard_of_net_sales({ share: margin })}
            value={profit.current}
            sum
          />
        </>
      )}
      <Amount label={m.dashboard_shipping_fees()} value={shipping} />
      <Amount label={m.tax()} value={tax} />
      {adjustments !== 0 && <Amount label={m.dashboard_other_refunds()} value={-adjustments} />}
      <Amount
        label={m.dashboard_total_customers_pay()}
        hint={m.dashboard_net_sales_shipping_fees()}
        value={total}
        sum
      />
    </dl>
  )
}

function Amount({
  label,
  hint,
  value,
  sum = false,
}: {
  label: string
  hint?: string
  value: number
  /** The result of the rows above. */
  sum?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-4 py-1.5',
        sum && 'mb-2 border-t border-border font-semibold last:mb-0',
      )}
    >
      <dt>
        {label}
        {hint && <span className="block font-normal text-muted-foreground">{hint}</span>}
      </dt>
      <dd className="shrink-0 tabular-nums">
        {/* Not "-0 ₫". */}
        {formatMoney(value === 0 ? 0 : value)}
      </dd>
    </div>
  )
}

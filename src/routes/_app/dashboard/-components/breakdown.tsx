import type { DashboardSummary } from '../../../../features/dashboard/model'
import { formatCount, formatShare } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import { t } from '../../../../lib/text'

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
      <Amount label={t('Tiền hàng // in reports')} value={goods} />
      <Amount label={t('Giảm giá')} value={-discounts} />
      <Amount label={t('Hàng trả hoặc bỏ khỏi đơn')} value={-returns} />
      <Amount label={t('Doanh thu thuần')} value={sales.current} sum />
      {profit && (
        <>
          <Amount label={t('Giá vốn')} value={profit.current - profit.sales} />
          {profit.unknownCost > 0 && (
            <Amount
              label={t('{count} đơn thiếu giá vốn, chưa tính', {
                count: formatCount(profit.unknownCost),
              })}
              value={profit.sales - sales.current}
            />
          )}
          <Amount
            label={t('Lãi gộp')}
            hint={margin && t('{share} doanh thu thuần', { share: margin })}
            value={profit.current}
            sum
          />
        </>
      )}
      <Amount label={t('Phí giao hàng')} value={shipping} />
      <Amount label={t('Thuế')} value={tax} />
      {adjustments !== 0 && <Amount label={t('Hoàn thêm cho khách')} value={-adjustments} />}
      <Amount
        label={t('Tổng khách phải trả')}
        hint={t('Doanh thu thuần, phí giao và thuế')}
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

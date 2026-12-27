import type { LinkProps } from '@tanstack/react-router'

import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import { daysText } from '../../../../features/dashboard/model'
import { margin } from '../../../../features/reports/model'
import type { SalesGroup, SalesRow, SalesSortKey } from '../../../../features/reports/model'
import { formatChange, formatCount, formatMonth, formatShare } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'

/** The id of the row that adds up the others. */
export const TOTAL = 'total'

const headers: Record<SalesGroup, string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
  product: 'Sản phẩm',
  variant: 'Phân loại',
  category: 'Danh mục',
  channel: 'Kênh bán',
  city: 'Khu vực',
  customer: 'Khách hàng',
}

/** What the orders, products or customers of the row without a name have in common. */
const nameless: Partial<Record<SalesGroup, string>> = {
  category: 'Chưa có danh mục',
  channel: 'Không có kênh',
  city: 'Không có địa chỉ giao',
  customer: 'Khách đã xóa',
}

/** Months that are cut off by the period say which days they have. */
export function stepName(by: SalesGroup, from: string, to: string) {
  const [year, month] = from.split('-').map(Number)
  const last = new Date(year, month, 0).getDate()
  const whole = from.endsWith('-01') && Number(to.slice(8)) === last
  return by === 'month' && whole ? formatMonth(from) : daysText(from, to)
}

function rowName(by: SalesGroup, { id, name, from, to }: SalesRow) {
  if (id === TOTAL) return 'Tổng cộng'
  if (from && to) return stepName(by, from, to)
  return name ?? nameless[by] ?? ''
}

interface ColumnOptions {
  by: SalesGroup
  /** Opens the orders of a row, for people who may see them. */
  ordersOf: (row: SalesRow) => Pick<LinkProps, 'to' | 'search'> | undefined
  costs: boolean
}

/** Below zero for what is taken off, but no "-0". */
const minus = (amount: number) => (amount === 0 ? 0 : -amount)

export function salesColumns({ by, ordersOf, costs }: ColumnOptions) {
  type SalesColumn = ListColumn<SalesRow, SalesSortKey>
  const amount = (
    id: SalesSortKey,
    header: string,
    value: (row: SalesRow) => number | null,
    more?: Partial<SalesColumn>,
  ): SalesColumn => ({
    id,
    header,
    sortKey: id,
    sortFirst: 'desc',
    align: 'right',
    className: 'whitespace-nowrap',
    value,
    cell: (row) => {
      const number = value(row)
      return number === null ? null : formatMoney(number)
    },
    ...more,
  })
  const count = (id: 'orders' | 'quantity' | 'returned', header: string) =>
    amount(id, header, (row) => row[id], { cell: (row) => formatCount(row[id]) })

  // Two start hidden, so that the profit fits on a laptop without scrolling.
  const columns: Array<SalesColumn> = [
    {
      id: 'name',
      header: headers[by],
      sortKey: 'name',
      className: 'min-w-40',
      value:
        by === 'variant'
          ? {
              'Sản phẩm': (row) => rowName(by, row),
              'Phân loại': ({ variant }) => variant,
              SKU: ({ sku }) => sku,
            }
          : (row) => rowName(by, row),
      cell: (row) => {
        const link = ordersOf(row)
        const name = rowName(by, row)
        const details = [row.variant, row.sku].filter(Boolean).join(' · ')
        return (
          <>
            {link ? <RowLink {...link}>{name}</RowLink> : name}
            {details && <span className="block text-muted-foreground">{details}</span>}
          </>
        )
      },
    },
    count('orders', 'Đơn'),
    count('quantity', 'Đã đặt'),
    { ...count('returned', 'Trả, bỏ'), startsHidden: true },
    amount('goods', 'Tiền hàng', ({ goods }) => goods),
    amount('discounts', 'Giảm giá', ({ discounts }) => minus(discounts)),
    amount('returns', 'Tiền hàng trả', ({ returns }) => minus(returns)),
    amount('sales', 'Doanh thu thuần', ({ sales }) => sales, { phone: 'aside' }),
    amount('previousSales', 'So kỳ trước', ({ previousSales }) => previousSales, {
      value: { 'Doanh thu kỳ trước': ({ previousSales }) => previousSales },
      cell: ({ sales, previousSales }) => (
        <span
          title={`Kỳ trước: ${formatMoney(previousSales)}`}
          className={cn(
            sales > previousSales && 'text-success',
            sales < previousSales && 'text-danger',
          )}
        >
          {formatChange(sales, previousSales)}
        </span>
      ),
    }),
  ]
  if (costs) {
    columns.push(
      amount('cost', 'Giá vốn', ({ cost }) => cost, { startsHidden: true }),
      amount('profit', 'Lãi gộp', ({ profit }) => profit, {
        cell: ({ profit, unknownCost }) => (
          <>
            {formatMoney(profit ?? 0)}
            {Boolean(unknownCost) && (
              <span className="block text-xs font-normal text-warning">
                thiếu giá vốn {formatCount(unknownCost ?? 0)} đơn
              </span>
            )}
          </>
        ),
      }),
      amount('margin', 'Tỷ suất', margin, {
        value: (row) => {
          const share = margin(row)
          return share === null ? null : formatShare(share)
        },
        cell: (row) => {
          const share = margin(row)
          return share === null ? '–' : formatShare(share)
        },
      }),
    )
  }
  // Time goes one way.
  return by === 'day' || by === 'week' || by === 'month'
    ? columns.map(({ sortKey: _sortKey, ...column }) => column as SalesColumn)
    : columns
}

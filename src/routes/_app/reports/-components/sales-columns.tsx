import type { LinkProps } from '@tanstack/react-router'

import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import { Change, countColumn, minus, moneyColumn } from '../../../../features/reports/columns'
import { subjectHeaders, subjectName } from '../../../../features/reports/subjects'
import { margin } from '../../../../features/reports/model'
import type { SalesGroup, SalesRow, SalesSortKey } from '../../../../features/reports/model'
import { formatCount, formatShare } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { t } from '../../../../lib/text'

interface ColumnOptions {
  by: SalesGroup
  /** Opens the orders of a row, for people who may see them. */
  ordersOf: (row: SalesRow) => Pick<LinkProps, 'to' | 'search'> | undefined
  costs: boolean
}

export function salesColumns({ by, ordersOf, costs }: ColumnOptions) {
  type SalesColumn = ListColumn<SalesRow, SalesSortKey>
  const amount = (
    id: SalesSortKey,
    header: string,
    value: (row: SalesRow) => number | null,
    more?: Partial<SalesColumn>,
  ): SalesColumn => moneyColumn(id, header, value, { sortKey: id, ...more })
  const count = (id: 'orders' | 'quantity' | 'returned', header: string) =>
    countColumn<SalesRow, SalesSortKey>(id, header, (row) => row[id], { sortKey: id })

  // Two start hidden, so that the profit fits on a laptop without scrolling.
  const columns: Array<SalesColumn> = [
    {
      id: 'name',
      header: subjectHeaders[by],
      sortKey: 'name',
      className: 'min-w-40',
      value:
        by === 'variant'
          ? {
              [t('Sản phẩm // one')]: (row) => subjectName(by, row),
              [t('Phân loại')]: ({ variant }) => variant,
              SKU: ({ sku }) => sku,
            }
          : (row) => subjectName(by, row),
      cell: (row) => {
        const link = ordersOf(row)
        const name = subjectName(by, row)
        const details = [row.variant, row.sku].filter(Boolean).join(' · ')
        return (
          <>
            {link ? <RowLink {...link}>{name}</RowLink> : name}
            {details && <span className="block text-muted-foreground">{details}</span>}
          </>
        )
      },
    },
    count('orders', t('Đơn')),
    count('quantity', t('Đã đặt')),
    { ...count('returned', t('Trả, bỏ')), startsHidden: true },
    amount('goods', t('Tiền hàng // in reports'), ({ goods }) => goods),
    amount('discounts', t('Giảm giá'), ({ discounts }) => minus(discounts)),
    amount('returns', t('Tiền hàng trả'), ({ returns }) => minus(returns)),
    amount('sales', t('Doanh thu thuần'), ({ sales }) => sales, { phone: 'aside' }),
    amount('previousSales', t('So kỳ trước'), ({ previousSales }) => previousSales, {
      value: { [t('Doanh thu kỳ trước')]: ({ previousSales }) => amountCell(previousSales) },
      cell: ({ sales, previousSales }) => <Change current={sales} previous={previousSales} />,
    }),
  ]
  if (costs) {
    columns.push(
      amount('cost', t('Giá vốn'), ({ cost }) => cost, { startsHidden: true }),
      amount('profit', t('Lãi gộp'), ({ profit }) => profit, {
        cell: ({ profit, unknownCost }) => (
          <>
            {formatMoney(profit ?? 0)}
            {Boolean(unknownCost) && (
              <span className="block text-xs font-normal text-warning">
                {t('thiếu giá vốn {count} đơn', {
                  count: formatCount(unknownCost ?? 0),
                })}
              </span>
            )}
          </>
        ),
      }),
      amount('margin', t('Tỷ suất'), margin, {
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

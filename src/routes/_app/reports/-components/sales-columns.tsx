import type { LinkProps } from '@tanstack/react-router'

import type { ListColumn } from '../../../../components/list'
import { Change, countColumn, minus, moneyColumn } from '../../../../features/reports/columns'
import { subjectColumn } from '../../../../features/reports/subjects'
import { isUnit, margin } from '../../../../features/reports/model'
import type { SalesGroup, SalesRow, SalesSortKey } from '../../../../features/reports/model'
import { counted, formatShare } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'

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
    subjectColumn(by, ordersOf),
    count('orders', m.reports_orders()),
    count('quantity', m.ordered()),
    { ...count('returned', m.reports_returned_removed()), startsHidden: true },
    amount('goods', m.gross_sales(), ({ goods }) => goods),
    amount('discounts', m.discount(), ({ discounts }) => minus(discounts)),
    amount('returns', m.reports_returns(), ({ returns }) => minus(returns)),
    amount('sales', m.net_sales(), ({ sales }) => sales, { phone: 'aside' }),
    amount('previousSales', m.reports_change(), ({ previousSales }) => previousSales, {
      value: {
        [m.reports_sales_in_period_before()]: ({ previousSales }) => amountCell(previousSales),
      },
      cell: ({ sales, previousSales }) => <Change current={sales} previous={previousSales} />,
    }),
  ]
  if (costs) {
    columns.push(
      amount('cost', m.cost(), ({ cost }) => cost, { startsHidden: true }),
      amount('profit', m.gross_profit(), ({ profit }) => profit, {
        cell: ({ profit, unknownCost }) => (
          <>
            {formatMoney(profit ?? 0)}
            {Boolean(unknownCost) && (
              <span className="block text-xs font-normal text-warning">
                {m.reports_orders_without_cost({ count: counted(unknownCost ?? 0) })}
              </span>
            )}
          </>
        ),
      }),
      amount('margin', m.reports_margin(), margin, {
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
  return isUnit(by) ? columns.map(({ sortKey: _sortKey, ...column }) => column) : columns
}

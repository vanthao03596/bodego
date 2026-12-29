import { AreaLink } from '../../../../components/links'
import type { BestSellerOrder, DashboardSummary } from '../../../../features/dashboard/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { counted, formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'

export const bestSellerLabels: Record<BestSellerOrder, string> = {
  sales: m.dashboard_sales(),
  quantity: m.quantity(),
  profit: m.dashboard_profit(),
}

interface BestSellersProps {
  products: DashboardSummary['bestSellers']
  by: BestSellerOrder
}

export function BestSellers({ products, by }: BestSellersProps) {
  // The API sends the best by any of them. They come sorted by sales, which breaks ties.
  const best = products
    .filter((product) => product[by] !== null)
    .sort((a, b) => (b[by] ?? 0) - (a[by] ?? 0))
    .slice(0, 5)
  if (best.length === 0) {
    return (
      <p className="px-card pt-3 pb-card text-sm text-muted-foreground">
        {products.length === 0
          ? m.dashboard_nothing_sold_in_this_period()
          : m.dashboard_there_are_no_costs()}
      </p>
    )
  }
  return (
    <ul className="divide-y divide-divider px-card pt-1 pb-2 text-sm">
      {best.map(({ productId, title, imageId, quantity, sales, profit }) => (
        <li key={productId ?? title} className="flex items-center gap-3 py-2.5">
          <Thumbnail imageId={imageId} />
          <div className="min-w-0 flex-1">
            {productId === null ? (
              title
            ) : (
              <AreaLink
                needs="products.view"
                to="/products/$productId"
                params={{ productId }}
                className="font-medium hover:underline"
              >
                {title}
              </AreaLink>
            )}
            <p className="text-muted-foreground">
              {by === 'quantity'
                ? formatMoney(sales)
                : m.dashboard_sold({ count: counted(quantity) })}
            </p>
          </div>
          <span className="shrink-0 tabular-nums">
            {by === 'quantity'
              ? formatCount(quantity)
              : formatMoney((by === 'profit' ? profit : sales) ?? 0)}
          </span>
        </li>
      ))}
    </ul>
  )
}

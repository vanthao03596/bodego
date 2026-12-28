import { AreaLink } from '../../../../components/links'
import { bestSellerOrders } from '../../../../features/dashboard/model'
import type { BestSellerOrder, DashboardSummary } from '../../../../features/dashboard/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { t } from '../../../../lib/text'

export const bestSellerLabels: Record<(typeof bestSellerOrders)[number], string> = {
  sales: t('Doanh thu'),
  quantity: t('Số lượng'),
  profit: t('Lãi'),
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
          ? t('Chưa bán được gì trong thời gian này.')
          : t('Chưa có giá vốn để tính lãi.')}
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
                : t('Đã bán {count}', { count: formatCount(quantity) })}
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

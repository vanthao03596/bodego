import type { ReactNode } from 'react'

import { howLong } from '../lib/format'
import { moneyOf } from '../lib/money'
import type { Shop } from '../lib/shop'
import type { Site } from '../server/env.server'
import { CashIcon, SwapIcon, TruckIcon } from './icons'

/** What people want to know before they buy, only as far as the shop has set it up. */
export function Promises({ shop, site }: { shop: Shop; site: Site }) {
  const { formatMoney, formatFee } = moneyOf(shop)
  const way = shop.deliveries.at(0)
  return (
    <ul className="shell grid gap-x-8 gap-y-5 md:grid-cols-3">
      {way && (
        <Point
          icon={<TruckIcon width={24} height={24} />}
          title={['Giao toàn quốc', howLong(way)].filter(Boolean).join(' ')}
        >
          {formatFee(way.price)}
          {way.freeFrom !== null && `, miễn phí cho đơn từ ${formatMoney(way.freeFrom)}`}
        </Point>
      )}
      {shop.returnDays > 0 && (
        <Point
          icon={<SwapIcon width={24} height={24} />}
          title={`Đổi trả trong ${shop.returnDays} ngày`}
        >
          Tính từ lúc nhận hàng
        </Point>
      )}
      <Point icon={<CashIcon width={24} height={24} />} title="Trả tiền khi nhận hàng">
        {site.transfer ? 'Hoặc chuyển khoản bằng mã QR' : 'Đưa tiền mặt cho người giao'}
      </Point>
    </ul>
  )
}

function Point({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span className="text-primary">{icon}</span>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </li>
  )
}

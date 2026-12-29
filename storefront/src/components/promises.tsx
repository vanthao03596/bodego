import type { ReactNode } from 'react'

import { howLong } from '../lib/format'
import { moneyOf } from '../lib/money'
import { hasVietQR, payBy } from '../lib/payment'
import type { Shop } from '../lib/shop'
import { m } from '../paraglide/messages'
import { CashIcon, SwapIcon, TruckIcon } from './icons'

/** What people want to know before they buy, only as far as the shop has set it up. */
export function Promises({ shop }: { shop: Shop }) {
  const way = shop.deliveries.at(0)
  const days = way && howLong(way)
  const ways = shop.paymentMethods
  const cash = ways.includes('cod')
  return (
    <ul className="shell grid gap-x-8 gap-y-5 md:grid-cols-3">
      {way && (
        <Point
          icon={<TruckIcon width={24} height={24} />}
          title={days ? m.promises_delivery_days({ days }) : m.promises_delivery()}
        >
          {moneyOf(shop).formatDelivery(way)}
        </Point>
      )}
      {shop.returnDays > 0 && (
        <Point
          icon={<SwapIcon width={24} height={24} />}
          title={m.promises_returns({ days: shop.returnDays })}
        >
          {m.promises_returns_hint()}
        </Point>
      )}
      {ways.length > 0 && (
        <Point
          icon={<CashIcon width={24} height={24} />}
          title={cash ? m.ways_cod_title() : payBy(ways)}
        >
          {cash && otherWays(shop)}
        </Point>
      )}
    </ul>
  )
}

/** For who doesn't want to pay in cash. */
function otherWays(shop: Shop) {
  const online = shop.paymentMethods.includes('online')
  if (!shop.paymentMethods.includes('bank_transfer')) {
    return online ? m.promises_or_card() : m.ways_cod_hint()
  }
  if (online) return m.promises_or_transfer_or_card()
  return hasVietQR(shop) ? m.promises_or_code() : m.promises_or_transfer()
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

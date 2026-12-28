import type { ReactNode } from 'react'

import { howLong } from '../lib/format'
import { moneyOf } from '../lib/money'
import { hasVietQR } from '../lib/payment'
import type { Shop } from '../lib/shop'
import { m } from '../messages'
import { CashIcon, SwapIcon, TruckIcon } from './icons'

/** What people want to know before they buy, only as far as the shop has set it up. */
export function Promises({ shop }: { shop: Shop }) {
  const { formatMoney, formatFee } = moneyOf(shop)
  const way = shop.deliveries.at(0)
  const ways = shop.paymentMethods
  const cash = ways.includes('cod')
  return (
    <ul className="shell grid gap-x-8 gap-y-5 md:grid-cols-3">
      {way && (
        <Point
          icon={<TruckIcon width={24} height={24} />}
          title={m.promises.delivery(howLong(way))}
        >
          {formatFee(way.price)}
          {way.freeFrom !== null && m.promises.freeFrom(formatMoney(way.freeFrom))}
        </Point>
      )}
      {shop.returnDays > 0 && (
        <Point
          icon={<SwapIcon width={24} height={24} />}
          title={m.promises.returns(shop.returnDays)}
        >
          {m.promises.returnsHint}
        </Point>
      )}
      {ways.length > 0 && (
        <Point
          icon={<CashIcon width={24} height={24} />}
          title={cash ? m.ways.cod.title : m.payBy(ways)}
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
    return online ? m.promises.orCard : m.ways.cod.hint
  }
  if (online) return m.promises.orTransferOrCard
  return hasVietQR(shop) ? m.promises.orCode : m.promises.orTransfer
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

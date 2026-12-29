import { m } from '../paraglide/messages'
import type { Shop } from './shop'

type Market = Pick<Shop, 'locale' | 'currency' | 'currencyDigits'>

const made = new WeakMap<Market, ReturnType<typeof createMoney>>()

/** Writes amounts in the shop's currency, the way people in its country do. */
export function moneyOf(shop: Market) {
  let money = made.get(shop)
  if (!money) made.set(shop, (money = createMoney(shop)))
  return money
}

function createMoney({ locale, currency, currencyDigits }: Market) {
  const writer = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    // "$" also for a dollar that isn't American: a shop has one currency.
    currencyDisplay: 'narrowSymbol',
    useGrouping: 'always',
    minimumFractionDigits: currencyDigits,
    maximumFractionDigits: currencyDigits,
  })
  const numbers = new Intl.NumberFormat(locale, { useGrouping: 'always' })

  /** "189.000đ", as price tags in Vietnam have it, or "$1,234.50". */
  const formatMoney = (amount: number) =>
    currency === 'VND' ? `${numbers.format(amount)}đ` : writer.format(amount / 10 ** currencyDigits)

  /** For what may cost nothing. */
  const formatFee = (amount: number) => (amount === 0 ? m.free() : formatMoney(amount))

  /** "30.000đ, miễn phí cho đơn từ 500.000đ". */
  const formatDelivery = ({
    price,
    freeFrom,
  }: Pick<Shop['deliveries'][number], 'price' | 'freeFrom'>) =>
    freeFrom === null
      ? formatFee(price)
      : m.fee_free_from({ fee: formatFee(price), amount: formatMoney(freeFrom) })

  /** "1234.50", for computers. */
  const plainMoney = (amount: number) => (amount / 10 ** currencyDigits).toFixed(currencyDigits)

  return { formatMoney, formatFee, formatDelivery, plainMoney }
}

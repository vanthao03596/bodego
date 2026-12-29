import type { ListColumn } from '../../components/list'
import { formatChange, formatCount, formatMonth } from '../../lib/format'
import { amountCell, formatMoney } from '../../lib/money'
import { cn } from '../../lib/utils'
import { daysText } from '../dashboard/model'
import { t } from '../../lib/text'

/** The id of the row that adds up the others. */
export const TOTAL = 'total'

/** Below zero for what is taken off, but no "-0". */
export const minus = (amount: number) => (amount === 0 ? 0 : -amount)

/** "11/2026". Months that are cut off by the period say which days they have. */
export function monthText(from: string, to: string) {
  const [year, month] = from.split('-').map(Number)
  const last = new Date(year, month, 0).getDate()
  const whole = from.endsWith('-01') && Number(to.slice(8)) === last
  return whole ? formatMonth(from) : daysText(from, to)
}

export function countColumn<TRow, TSortKey extends string>(
  id: string,
  header: string,
  value: (row: TRow) => number | null,
  more?: Partial<ListColumn<TRow, TSortKey>>,
): ListColumn<TRow, TSortKey> {
  return {
    id,
    header,
    sortFirst: 'desc',
    align: 'right',
    className: 'whitespace-nowrap',
    value,
    cell: (row) => {
      const number = value(row)
      return number === null ? null : formatCount(number)
    },
    ...more,
  }
}

/** A number to sort by, under its own name. */
export const sortedCount = <TRow, TSortKey extends string>(
  id: TSortKey,
  header: string,
  value: (row: TRow) => number | null,
  more?: Partial<ListColumn<TRow, TSortKey>>,
) => countColumn<TRow, TSortKey>(id, header, value, { sortKey: id, ...more })

export const moneyColumn = <TRow, TSortKey extends string>(
  id: string,
  header: string,
  value: (row: TRow) => number | null,
  more?: Partial<ListColumn<TRow, TSortKey>>,
) =>
  countColumn<TRow, TSortKey>(id, header, value, {
    value: (row) => amountCell(value(row)),
    cell: (row) => {
      const amount = value(row)
      return amount === null ? null : formatMoney(amount)
    },
    ...more,
  })

/** How much more or less than in the period before. */
export function Change({ current, previous }: { current: number; previous: number }) {
  return (
    <span
      title={t('Kỳ trước: {amount}', { amount: formatMoney(previous) })}
      className={cn(current > previous && 'text-success', current < previous && 'text-danger')}
    >
      {formatChange(current, previous)}
    </span>
  )
}

/** Its name in a file, unless the product has only one. */
export const ownVariant = (variant: string | null) => (variant === 'Default Title' ? null : variant)

import { counted } from '../../lib/format'
import { m } from '../../lib/text'

/** As the API counts what is running low (`inventory.Low`). */
const LOW = 14

/** For how long the stock lasts. Past a year, the days are only a guess. */
export function DaysLeft({ days }: { days: number | null }) {
  if (days === null) return '–'
  if (days > 365) return m.inventory_over_a_year()
  const text = m.days({ count: counted(days) })
  // With none left, the stock beside it is red already.
  if (days === 0 || days >= LOW) return text
  return <span className="font-medium text-warning">{text}</span>
}

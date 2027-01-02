import { m } from '../paraglide/messages'
import type { Shop } from './shop'

export interface Days {
  minDays: number | null
  maxDays: number | null
}

/**
 * Writes days and times the way the shop chose to in its panel, and in its time zone: the same on
 * the server and on every phone.
 */
export function createDates({
  timezone,
  dateFormat,
  timeFormat,
}: Pick<Shop, 'timezone' | 'dateFormat' | 'timeFormat'>) {
  const reader = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
  const read = (date: Date) =>
    Object.fromEntries(reader.formatToParts(date).map(({ type, value }) => [type, value]))

  /** "27/12/2025", or "27/12" while it's that year: for what can be long ago. */
  function formatPast(iso: string, now = new Date()) {
    const date = new Date(iso)
    const { year } = read(date)
    const day = formatDay(date)
    if (year === read(now).year) return day
    return dateFormat === 'yyyy-MM-dd'
      ? `${year}-${day}`
      : [beforeStop(day), year].join(dateFormat[2])
  }

  /** "27/12". The year goes without saying. The emails write it the same: see `email/news.go`. */
  function formatDay(date: Date) {
    const { day, month } = read(date)
    switch (dateFormat) {
      case 'dd/MM/yyyy':
        return `${day}/${month}`
      case 'MM/dd/yyyy':
        return `${month}/${day}`
      case 'dd.MM.yyyy':
        return `${day}.${month}.`
      case 'dd-MM-yyyy':
        return `${day}-${month}`
      case 'yyyy-MM-dd':
        return `${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    }
  }

  /** "27/12, 14:30" or "27/12, 2:30 CH" */
  function formatMoment(iso: string) {
    const date = new Date(iso)
    const parts = read(date)
    const [hour, minute] = [Number(parts.hour), parts.minute.padStart(2, '0')]
    const time =
      timeFormat === '24h'
        ? `${String(hour).padStart(2, '0')}:${minute}`
        : `${hour % 12 || 12}:${minute} ${hour < 12 ? m.am() : m.pm()}`
    return `${formatDay(date)}, ${time}`
  }

  /** When a parcel sent today arrives: "30/12 – 1/1". */
  function arrival({ minDays, maxDays }: Days, from = new Date()) {
    const after = (days: number) => formatDay(new Date(from.getTime() + days * 86_400_000))
    const first = minDays ?? maxDays
    const last = maxDays ?? minDays
    if (first === null || last === null) return undefined
    return first === last ? after(last) : `${after(first)} – ${after(last)}`
  }

  return { formatDay, formatPast, formatMoment, arrival }
}

/** For the end of a sentence: in Germany a day has a full stop of its own. */
export const beforeStop = (day: string) => day.replace(/\.$/, '')

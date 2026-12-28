/*
 * The shop's time zone and the way it writes dates and times. Every time in the panel is shown,
 * typed and exported in them, whatever the zone of the computer: see the settings page `/regional`.
 */

export const dateFormats = ['dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd'] as const
export type DateFormat = (typeof dateFormats)[number]
export const timeFormats = ['24h', '12h'] as const
export type TimeFormat = (typeof timeFormats)[number]

export interface Region {
  /** An IANA name. */
  timezone: string
  dateFormat: DateFormat
  timeFormat: TimeFormat
}

/** Reads and writes the clock on the wall of a time zone. */
export function wallClock(timeZone: string) {
  const reader = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })

  /** What the clock says at this moment, as if it were UTC: read it with `getUTCHours` and so on. */
  function at(moment: Date | number) {
    const time = Number(moment)
    const read = Object.fromEntries(
      reader.formatToParts(time).map(({ type, value }) => [type, Number(value)]),
    )
    const { year, month, day, hour, minute, second } = read
    const milliseconds = ((time % 1000) + 1000) % 1000
    return new Date(Date.UTC(year, month - 1, day, hour, minute, second, milliseconds))
  }

  /**
   * The moment when the clock says this, `YYYY-MM-DDTHH:mm`. Where clocks change, a time that comes
   * twice is the first of the two, and one that is skipped is that much later.
   */
  function when(text: string) {
    const wall = Date.parse(`${text}Z`)
    const candidate = (days: number) => {
      const near = wall + days * 86_400_000
      return wall - (at(near).getTime() - near)
    }
    const [before, after] = [candidate(-1), candidate(1)]
    const isRight = (time: number) => at(time).getTime() === wall
    return new Date(!isRight(before) && isRight(after) ? after : before)
  }

  return { at, when }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Writes dates and times. Each takes a date whose UTC fields say what to write. */
export function dateWriter({ dateFormat, timeFormat }: Omit<Region, 'timezone'>) {
  const separator = dateFormat === 'dd/MM/yyyy' ? '/' : '-'
  const yearFirst = dateFormat === 'yyyy-MM-dd'
  const join = (...parts: Array<string | number>) =>
    (yearFirst ? parts.toReversed() : parts).join(separator)

  const month = (date: Date) => pad(date.getUTCMonth() + 1)
  const day = (date: Date) => pad(date.getUTCDate())
  const write = {
    /** "05/12/2026" */
    date: (date: Date) => join(day(date), month(date), date.getUTCFullYear()),
    /** "05/12" */
    dayMonth: (date: Date) => join(day(date), month(date)),
    /** "5/12", where there is little room. */
    short: (date: Date) =>
      yearFirst ? write.dayMonth(date) : join(date.getUTCDate(), date.getUTCMonth() + 1),
    /** "12/2026" */
    month: (date: Date) => join(month(date), date.getUTCFullYear()),
    /** "21:07" or "9:07 CH" */
    time(date: Date) {
      const [hours, minutes] = [date.getUTCHours(), pad(date.getUTCMinutes())]
      return timeFormat === '24h'
        ? `${pad(hours)}:${minutes}`
        : `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'SA' : 'CH'}`
    },
    dateTime: (date: Date) => `${write.time(date)} ${write.date(date)}`,
  }
  return write
}

const prepare = (region: Region) => ({
  region,
  clock: wallClock(region.timezone),
  write: dateWriter(region),
})

/** What a new shop starts with. */
let current = prepare({
  timezone: 'Asia/Ho_Chi_Minh',
  dateFormat: 'dd/MM/yyyy',
  timeFormat: '24h',
})
let known = false

/** The settings in use now. */
export const shopRegion = () => current

/**
 * Uses other settings from now on. Not while a page is open: a time typed there would be read in
 * another zone than it was shown in. `src/router.tsx` does it on the way to the next page.
 */
export function applyRegion(region: Region) {
  known = true
  if (JSON.stringify(region) !== JSON.stringify(current.region)) current = prepare(region)
}

/** For the first page, which nothing was shown before. */
export function startWithRegion(region: Region) {
  if (!known) applyRegion(region)
}

import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from '@ui-sdk/react/date-picker'

import { ChevronLeftIcon, ChevronRightIcon } from './icons'
import { m } from '../lib/text'

/** What a date picker's popup shows: months next to each other, and the buttons to page. */
export function CalendarMonths({ count = 1 }: { count?: 1 | 2 }) {
  return (
    <>
      <CalendarPrevious aria-label={m.previous_month()}>
        <ChevronLeftIcon />
      </CalendarPrevious>
      <CalendarHeading className="first-letter:uppercase" />
      <CalendarNext aria-label={m.next_month()}>
        <ChevronRightIcon />
      </CalendarNext>
      <div className="flex justify-center gap-6">
        <Month offset={0} />
        {count === 2 && <Month offset={1} />}
      </div>
    </>
  )
}

const Month = ({ offset }: { offset: number }) => (
  <CalendarGrid offset={offset} className="self-start">
    <CalendarWeekdays>{(index) => <CalendarWeekday index={index} />}</CalendarWeekdays>
    <CalendarWeeks>{(cell) => <CalendarDay value={cell.date} />}</CalendarWeeks>
  </CalendarGrid>
)

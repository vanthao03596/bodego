import { z } from 'zod'

import { dateText, halfDate } from '../../lib/date-text'
import { fromLocalInput, toLocalInput } from '../../lib/format'
import { m } from '../../lib/text'
import { dayIn, isOdd } from './model'
import type { Schedule } from './model'

/**
 * When to show a version, in the shop's time zone. Only a new one can start at once, and then it
 * has to end. Of one that is running, only the end counts, and without one it stays.
 */
export const timesSchema = (about: 'new' | 'waiting' | 'running') =>
  z
    .object({ atOnce: z.boolean(), startsAt: z.string(), endsAt: dateText() })
    .superRefine((times, context) => {
      const issue = (path: keyof typeof times, message: string) =>
        context.addIssue({ code: 'custom', path: [path], message })
      const { atOnce, startsAt, endsAt } = times
      const isPast = (time: string) => fromLocalInput(time).getTime() <= Date.now()
      if (atOnce && !endsAt) issue('endsAt', m.website_schedule_choose_end())
      if (about !== 'running' && !atOnce) {
        if (!startsAt) issue('startsAt', m.website_schedule_choose_start())
        else if (startsAt === halfDate) issue('startsAt', m.this_date_isnt_complete())
        else if (isOdd(startsAt)) issue('startsAt', m.website_check_year())
        else if (isPast(startsAt)) issue('startsAt', m.website_schedule_later())
      }
      if (endsAt === halfDate) return
      if (isOdd(endsAt)) issue('endsAt', m.website_check_year())
      else if (endsAt && isPast(endsAt)) issue('endsAt', m.website_schedule_later())
      else if (endsAt && !atOnce && startsAt !== halfDate && endsAt <= startsAt)
        issue('endsAt', m.discounts_it_has_to_end())
    })
export type TimesForm = z.infer<ReturnType<typeof timesSchema>>

/** The times of what is scheduled, or the next midnight. */
export const toTimes = (schedule: Schedule | null): TimesForm => ({
  atOnce: false,
  startsAt: schedule ? toLocalInput(schedule.startsAt) : `${dayIn(1)}T00:00`,
  endsAt: toLocalInput(schedule?.endsAt ?? null),
})
const toMoment = (time: string) => (time ? fromLocalInput(time).toISOString() : null)
/** As the API takes them. Null: at once, and for good. */
export const toPlan = ({ atOnce, startsAt, endsAt }: TimesForm) => ({
  startsAt: atOnce ? null : toMoment(startsAt),
  endsAt: toMoment(endsAt),
})
export type Plan = ReturnType<typeof toPlan>

import type { UseMutationResult } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../components/button'
import { ConfirmDialog } from '../../../components/confirm-dialog'
import { FormDateField } from '../../../components/date-field'
import { FormDialog } from '../../../components/form-dialog'
import { FormCheckboxField } from '../../../components/form-fields'
import { ClockIcon } from '../../../components/icons'
import { toast } from '../../../components/toaster'
import { isLate } from '../../../features/website/model'
import type { Edited, Schedule } from '../../../features/website/model'
import { timesSchema, toPlan, toTimes } from '../../../features/website/times'
import type { Plan } from '../../../features/website/times'
import { useCan } from '../../../lib/auth/auth'
import { formatDateTime } from '../../../lib/format'
import { m } from '../../../lib/text'
import { useZodForm } from '../../../lib/use-zod-form'
import { cn, errorMessage } from '../../../lib/utils'

/** As in the editor: the last message about the page takes the place of the ones before. */
const ABOUT = 'website'

/** Asks when customers see the version that is open, or other times for one that is scheduled. */
export function TimesDialog({
  schedule,
  hidden,
  about,
  saving: { isPending, error },
  onSubmit,
  onClose,
}: {
  schedule: Schedule | null
  /** Customers can't open the page now, and won't afterwards. */
  hidden: boolean
  about: Parameters<typeof timesSchema>[0]
  saving: Pick<UseMutationResult<unknown>, 'isPending' | 'error'>
  onSubmit: (plan: Plan) => void
  onClose: () => void
}) {
  const isNew = about === 'new'
  const [values] = useState(() => toTimes(schedule))
  const { control, submit, watch } = useZodForm({
    schema: timesSchema(about),
    values,
    serverError: error,
    onSubmit: (times) => onSubmit(toPlan(times)),
  })
  const atOnce = watch('atOnce')
  return (
    <FormDialog
      title={isNew ? m.website_schedule() : m.website_schedule_change()}
      submitLabel={
        atOnce ? m.website_schedule_publish_now() : isNew ? m.website_schedule() : m.save()
      }
      pending={isPending}
      error={error}
      onSubmit={submit}
      onClose={onClose}
    >
      {isNew && (
        <p className="text-sm text-muted-foreground">
          {m.website_schedule_about()}
          {schedule &&
            ` ${m.website_schedule_replaces({ time: formatDateTime(schedule.startsAt) })}`}
        </p>
      )}
      {isNew && (
        <FormCheckboxField label={m.website_schedule_at_once()} control={control} name="atOnce" />
      )}
      {about !== 'running' && !atOnce && (
        <FormDateField
          label={m.start()}
          hint={m.website_schedule_zone()}
          pickedTime="00:00"
          control={control}
          name="startsAt"
        />
      )}
      <FormDateField
        label={m.end()}
        hint={hidden ? m.website_schedule_end_hides_hint() : m.website_schedule_end_hint()}
        pickedTime="23:59"
        control={control}
        name="endsAt"
      />
    </FormDialog>
  )
}

/** Says when the page changes by itself, with everything that can be done about it. */
export function ScheduleStrip<TRecord extends Edited<object>>({
  schedule,
  saving,
  onTimes,
  callOff,
  waiting,
  hidden,
  drafted,
  dirty,
  onOpen,
  onNow,
  onLeave,
}: {
  schedule: Schedule
  saving: Pick<UseMutationResult<unknown>, 'isPending' | 'error' | 'reset'>
  onTimes: (times: Partial<Plan>, onSuccess: (answer: { saved: TRecord }) => void) => void
  callOff: UseMutationResult<TRecord, Error, string>
  /** The version that waits is open, not the page as it is. */
  waiting: boolean
  hidden: boolean
  /** The page has a draft, which stays when the schedule is called off. */
  drafted: boolean
  /** Not all of what is open is saved. */
  dirty: boolean
  onOpen: () => void
  /** Publishes the version that waits, the way it's open here. */
  onNow: () => void
  /** What was open here is gone. `page` is what staff go on from now. */
  onLeave: (page: TRecord) => void
}) {
  const canEdit = useCan('settings.edit')
  const [asking, setAsking] = useState<'times' | 'call-off' | null>(null)
  const { running, hides } = schedule
  const start = formatDateTime(schedule.startsAt)
  const end = formatDateTime(schedule.endsAt ?? schedule.startsAt)
  const close = () => {
    saving.reset()
    callOff.reset()
    setAsking(null)
  }
  const says = isLate(schedule)
    ? m.website_schedule_late()
    : running
      ? waiting
        ? m.website_schedule_returns({ end })
        : hides
          ? m.website_schedule_until_hidden({ end })
          : m.website_schedule_until({ end })
      : schedule.endsAt
        ? m.website_schedule_from_to({ start, end })
        : m.website_schedule_from({ start })
  const what = running
    ? hides
      ? m.website_schedule_end_hides({ end })
      : m.website_schedule_end_back({ end })
    : drafted
      ? m.website_schedule_call_off_loses()
      : m.website_schedule_call_off_hint()
  return (
    <section
      aria-label={m.website_schedule()}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 text-sm sm:py-1.5',
        isLate(schedule) ? 'bg-warning-subtle' : 'bg-primary-subtle',
      )}
    >
      <p className="flex min-w-60 flex-1 items-center gap-2">
        <ClockIcon className="size-4 shrink-0" />
        {says}
      </p>
      <div className="-mx-2 flex flex-wrap items-center">
        {!waiting && !hides && (
          <Button variant="ghost" size="sm" onClick={onOpen}>
            {running ? m.website_schedule_open_back() : m.website_schedule_open()}
          </Button>
        )}
        {canEdit && (
          <>
            {waiting && !running && (
              <Button variant="ghost" size="sm" onClick={onNow}>
                {m.website_schedule_publish_now()}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setAsking('times')}>
              {m.website_schedule_change()}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAsking('call-off')}>
              {running ? m.website_schedule_end_now() : m.website_schedule_call_off()}
            </Button>
          </>
        )}
      </div>
      {asking === 'times' && (
        <TimesDialog
          schedule={schedule}
          hidden={running ? hides : hidden}
          about={running ? 'running' : 'waiting'}
          saving={saving}
          onSubmit={({ startsAt, endsAt }) =>
            onTimes(running ? { endsAt } : { startsAt, endsAt }, ({ saved }) => {
              close()
              toast.success(
                saved.schedule ? m.website_schedule_changed() : m.website_schedule_kept(),
                ABOUT,
              )
              if (waiting && !saved.schedule) onLeave(saved)
            })
          }
          onClose={close}
        />
      )}
      {asking === 'call-off' && (
        <ConfirmDialog
          title={
            running ? m.website_schedule_end_question() : m.website_schedule_call_off_question()
          }
          description={dirty ? `${what} ${m.website_schedule_unsaved()}` : what}
          confirmLabel={running ? m.website_schedule_end_now() : m.website_schedule_call_off()}
          cancelLabel={m.keep_editing()}
          pending={callOff.isPending}
          error={callOff.error ? errorMessage(callOff.error) : undefined}
          onConfirm={() =>
            callOff.mutate(schedule.savedAt, {
              onSuccess: (saved) => {
                close()
                toast.success(
                  !running
                    ? m.website_schedule_called_off()
                    : hides
                      ? m.website_schedule_ended_hidden()
                      : m.website_schedule_ended(),
                  ABOUT,
                )
                onLeave(saved)
              },
            })
          }
          onCancel={close}
        />
      )}
    </section>
  )
}

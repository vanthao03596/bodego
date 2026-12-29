import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { addDays } from '@ui-sdk/core/date'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'

import { FormCheckboxField } from '../../components/form-fields'
import { FormNumberField } from '../../components/number-input'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  daysOf,
  returnFormSchema,
  returnSettingsQuery,
  saveReturnSettings,
  toReturnForm,
} from '../../features/returns/api'
import { useCan } from '../../lib/auth/auth'
import { withSeen } from '../../lib/crud/seen'
import { formatDay, today } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/return-policy')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, returnSettingsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.returns()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: ReturnPolicyPage,
})

function ReturnPolicyPage() {
  const { data: settings } = useSuspenseQuery(returnSettingsQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveReturnSettings)
  const {
    control,
    submit,
    discard,
    formState: { isDirty },
  } = useZodForm({
    schema: returnFormSchema,
    values: toReturnForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (_values, changes, reset, opened) =>
      save.mutate(withSeen(changes, opened), {
        onSuccess: (saved) => {
          reset(toReturnForm(saved))
          toast.success(m.return_policy_saved_return_settings())
        },
      }),
  })
  const [text, online] = useWatch({ control, name: ['days', 'online'] })
  const days = daysOf(text)
  const [day] = useState(today)

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={m.returns()}
        description={m.return_policy_what_shop_promises_customers()}
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title={m.return_policy_time_limit()}>
            <FormNumberField
              label={m.return_policy_days_customers_have_to_return()}
              hint={m.return_policy_from_day_customer_gets()}
              className="max-w-sm"
              placeholder="0"
              control={control}
              name="days"
            />
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {days === null || days === 0
                ? m.return_policy_website_doesnt_mention_returns()
                : m.return_policy_something_delivered_today({
                    date: formatDay(addDays(day, days)),
                  })}
            </p>
          </FormSection>
          <FormSection title={m.return_policy_website()}>
            <FormCheckboxField
              control={control}
              name="online"
              label={m.return_policy_customers_can_ask_for_return()}
              hint={m.return_policy_within_time_above_customers_choose()}
            />
            {online && days === 0 && (
              <p className="text-sm text-muted-foreground">
                {m.return_policy_customers_can_only_ask()}
              </p>
            )}
          </FormSection>
        </fieldset>
        <FormFooter
          needs="settings.edit"
          dirty={isDirty}
          saving={save.isPending}
          error={save.error}
          submitLabel={m.save_changes()}
          onDiscard={discard}
        />
      </form>
    </div>
  )
}

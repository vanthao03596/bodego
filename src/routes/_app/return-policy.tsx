import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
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

export const Route = createFileRoute('/_app/return-policy')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, returnSettingsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Đổi trả') }] }),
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
    formState: { errors, isDirty },
  } = useZodForm({
    schema: returnFormSchema,
    values: toReturnForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (_values, changes, reset, opened) =>
      save.mutate(withSeen(changes, opened), {
        onSuccess: (saved) => {
          reset(toReturnForm(saved))
          toast.success('Đã lưu cài đặt đổi trả.')
        },
      }),
  })
  const [text, online] = useWatch({ control, name: ['days', 'online'] })
  const days = daysOf(text)
  const [day] = useState(today)

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title="Đổi trả"
        description="Điều shop hứa với khách. Nhân viên vẫn tạo được phiếu trả hoặc đổi khi đã quá hạn."
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title="Thời hạn">
            <FormNumberField
              label="Số ngày khách được đổi trả"
              hint="Tính từ ngày khách nhận hàng. Để trống nếu shop không nhận đổi trả."
              className="max-w-sm"
              placeholder="0"
              control={control}
              name="days"
              error={errors.days?.message}
            />
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {days === null || days === 0
                ? 'Trang bán hàng không nhắc đến đổi trả.'
                : `Khách nhận hàng hôm nay được đổi trả đến hết ngày ${formatDay(daysAfter(day, days))}.`}
            </p>
          </FormSection>
          <FormSection title="Trang bán hàng">
            <FormCheckboxField
              control={control}
              name="online"
              label="Khách gửi yêu cầu đổi trả trong trang đơn hàng"
              hint="Trong thời hạn trên, khách chọn món muốn trả, lý do, và lấy lại tiền hoặc đổi sang phân loại khác. Bạn duyệt hoặc từ chối từng yêu cầu ở trang đơn hàng."
            />
            {online && days === 0 && (
              <p className="text-sm text-muted-foreground">
                Khách chỉ gửi được khi có số ngày đổi trả.
              </p>
            )}
          </FormSection>
        </fieldset>
        <FormFooter
          needs="settings.edit"
          dirty={isDirty}
          saving={save.isPending}
          error={save.error}
          submitLabel="Lưu thay đổi"
          onDiscard={discard}
        />
      </form>
    </div>
  )
}

/** `YYYY-MM-DD`, this many days later. */
function daysAfter(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

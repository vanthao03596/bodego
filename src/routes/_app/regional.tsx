import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'

import { FormSelectField } from '../../components/form-fields'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  dateFormatLabels,
  regionQuery,
  regionSchema,
  saveRegion,
  timeFormatLabels,
  zoneOptions,
} from '../../features/regional/api'
import { useCan } from '../../lib/auth/auth'
import { withSeen } from '../../lib/crud/seen'
import { dateFormats, dateWriter, timeFormats, wallClock } from '../../lib/region'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'

export const Route = createFileRoute('/_app/regional')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, regionQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Ngày giờ') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: RegionalPage,
})

const dateOptions = dateFormats.map((value) => ({ value, label: dateFormatLabels[value] }))
const timeOptions = timeFormats.map((value) => ({ value, label: timeFormatLabels[value] }))

function RegionalPage() {
  const { data: settings } = useSuspenseQuery(regionQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveRegion)
  const {
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: regionSchema,
    values: settings,
    record: settings,
    serverError: save.error,
    onSubmit: (_values, changes, reset, opened) =>
      save.mutate(withSeen(changes, opened), {
        onSuccess: (saved) => {
          reset(saved)
          toast.success('Đã lưu cài đặt ngày giờ.')
        },
      }),
  })
  const [timezone, dateFormat, timeFormat] = useWatch({
    control,
    name: ['timezone', 'dateFormat', 'timeFormat'],
  })
  const [opened] = useState(() => Date.now())
  const now = dateWriter({ dateFormat, timeFormat }).dateTime(wallClock(timezone).at(opened))

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title="Ngày giờ"
        description="Dùng chung cho trang quản trị, file Excel và trang bán hàng, dù mở trên máy ở múi giờ nào."
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title="Múi giờ">
            <FormSelectField
              label="Múi giờ của cửa hàng"
              hint="Quyết định một ngày bắt đầu lúc nào trong báo cáo và bộ lọc, và giờ bạn nhập cho khuyến mãi."
              options={zoneOptions(settings.timezone)}
              control={control}
              name="timezone"
              error={errors.timezone?.message}
            />
            {timezone !== settings.timezone && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                Sau khi lưu, báo cáo cũ cũng được chia lại theo ngày của múi giờ mới. Khuyến mãi và
                lịch đăng bán đã hẹn vẫn chạy đúng thời điểm cũ, nên giờ hiển thị của chúng sẽ khác.
              </p>
            )}
          </FormSection>
          <FormSection title="Cách hiển thị">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormSelectField
                label="Kiểu ngày"
                options={dateOptions}
                control={control}
                name="dateFormat"
              />
              <FormSelectField
                label="Kiểu giờ"
                options={timeOptions}
                control={control}
                name="timeFormat"
              />
            </div>
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              Bây giờ ở cửa hàng là {now}.
            </p>
            <p className="text-sm text-muted-foreground">
              Các ô nhập ngày vẫn theo thứ tự ngày, tháng, năm và giờ 24 tiếng.
            </p>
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

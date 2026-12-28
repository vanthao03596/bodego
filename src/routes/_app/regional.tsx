import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'

import { FormSelectField, SelectField } from '../../components/form-fields'
import { AreaLink } from '../../components/links'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  countriesQuery,
  countryOptions,
  currencyOptions,
  dateFormatLabels,
  languageLabels,
  regionFormSchema,
  regionQuery,
  saveRegion,
  timeFormatLabels,
  zoneOptions,
} from '../../features/regional/api'
import { taxSettingsQuery, toTaxForm, usualTax } from '../../features/taxes/api'
import { useCan } from '../../lib/auth/auth'
import { withSeen } from '../../lib/crud/seen'
import {
  dateFormats,
  dateWriter,
  languages,
  moneyWriter,
  timeFormats,
  wallClock,
} from '../../lib/region'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'

export const Route = createFileRoute('/_app/regional')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, regionQuery),
      loadQuery(queryClient, countriesQuery),
      loadQuery(queryClient, taxSettingsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle('Quốc gia và ngày giờ') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: RegionalPage,
})

const languageOptions = languages.map((value) => ({ value, label: languageLabels[value] }))
const dateOptions = dateFormats.map((value) => ({ value, label: dateFormatLabels[value] }))
const timeOptions = timeFormats.map((value) => ({ value, label: timeFormatLabels[value] }))

function RegionalPage() {
  const { data: settings } = useSuspenseQuery(regionQuery)
  const { data: countries } = useSuspenseQuery(countriesQuery)
  const { data: taxes } = useSuspenseQuery(taxSettingsQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveRegion)
  const {
    control,
    submit,
    discard,
    setValue,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: regionFormSchema,
    values: settings,
    record: settings,
    serverError: save.error,
    onSubmit: (_values, changes, reset, opened) =>
      save.mutate(withSeen(changes, opened), {
        onSuccess: (saved) => {
          reset(saved)
          toast.success('Đã lưu cài đặt.')
        },
      }),
  })
  const [country, currency, timezone, dateFormat, timeFormat] = useWatch({
    control,
    name: ['country', 'currency', 'timezone', 'dateFormat', 'timeFormat'],
  })
  const [opened] = useState(() => Date.now())
  const [oldCountry] = useState(settings.country)
  const now = dateWriter({ dateFormat, timeFormat }).dateTime(wallClock(timezone).at(opened))

  const pickCountry = (code: string) => {
    const usual = countries.find((one) => one.code === code)
    if (!usual) return
    setValue('country', code, { shouldDirty: true })
    if (!settings.currencyFixed) setValue('currency', usual.currency, { shouldDirty: true })
    setValue('language', usual.language, { shouldDirty: true })
    setValue('timezone', usual.timezone, { shouldDirty: true })
    setValue('dateFormat', usual.dateFormat, { shouldDirty: true })
  }
  type Style = Pick<typeof settings, 'locale' | 'currency' | 'currencyDigits'>
  const price = (style: Style, value = 150_000) => moneyWriter(style).format(value)
  const here = countries.find(({ code }) => code === country)
  const { locale } = here ?? settings
  // It stays after saving, when these are the next things to look at.
  const usual = here && usualTax(here, toTaxForm(taxes))
  const { currencyDigits } = countries.find((one) => one.currency === currency) ?? settings
  const next = { locale, currency, currencyDigits }
  // Both prices have the same digits: nothing is converted.
  const kept = `Các giá bạn đã nhập giữ nguyên con số, không quy đổi: ${price(settings)} thành ${price(next)}.`
  const rounded =
    currencyDigits < settings.currencyDigits
      ? ` Tiền tệ mới không có phần lẻ nên các giá được làm tròn: ${price(settings, 19.95)} thành ${price(next, 19.95)}.`
      : ''

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title="Quốc gia và ngày giờ"
        description="Dùng chung cho trang quản trị, file Excel, email và trang bán hàng, dù mở trên máy ở nước nào."
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title="Quốc gia">
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="Cửa hàng ở"
                hint={
                  settings.currencyFixed
                    ? 'Chọn nước thì ngôn ngữ, múi giờ và kiểu ngày bên dưới đổi theo.'
                    : 'Chọn nước thì tiền tệ, ngôn ngữ, múi giờ và kiểu ngày đổi theo.'
                }
                options={countryOptions(countries)}
                value={country}
                onValueChange={pickCountry}
                error={errors.country?.message}
              />
              <FormSelectField
                label="Tiền tệ"
                hint={
                  settings.currencyFixed
                    ? 'Đã có đơn hàng hoặc đơn nhập hàng nên không đổi được nữa.'
                    : 'Không đổi được nữa khi đã có đơn đầu tiên.'
                }
                options={currencyOptions(countries)}
                disabled={settings.currencyFixed}
                control={control}
                name="currency"
                error={errors.currency?.message}
              />
            </div>
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {currency === settings.currency
                ? `Giá sẽ hiện như ${price(next)}.`
                : `${kept}${rounded} Hãy xem lại giá sau khi lưu.`}
            </p>
            {country !== oldCountry && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                {usual && `${usual.text} `}Sau khi lưu, hãy xem lại trang{' '}
                <AreaLink needs="settings.edit" to="/taxes">
                  Thuế
                </AreaLink>{' '}
                và{' '}
                <AreaLink needs="payments.edit" to="/payments">
                  Thanh toán
                </AreaLink>
                .
              </p>
            )}
          </FormSection>
          <FormSection title="Ngôn ngữ">
            <FormSelectField
              label="Ngôn ngữ cho khách"
              hint="Dùng trên trang bán hàng, trong email và phiếu giao hàng. Tên sản phẩm, danh mục và cách giao vẫn hiện như bạn đã nhập."
              options={languageOptions}
              control={control}
              name="language"
              error={errors.language?.message}
            />
          </FormSection>
          <FormSection title="Múi giờ">
            <FormSelectField
              label="Múi giờ của cửa hàng"
              hint="Quyết định một ngày bắt đầu lúc nào trong báo cáo và bộ lọc, và giờ bạn nhập cho khuyến mãi."
              options={zoneOptions(settings.timezone, timezone)}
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
              Các ô nhập ngày theo thứ tự{' '}
              {dateFormat === 'MM/dd/yyyy' ? 'tháng, ngày, năm' : 'ngày, tháng, năm'} và giờ 24
              tiếng.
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

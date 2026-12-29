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
import { dateFormats, dateWriter, moneyWriter, timeFormats, wallClock } from '../../lib/region'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { languages, t } from '../../lib/text'

export const Route = createFileRoute('/_app/regional')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, regionQuery),
      loadQuery(queryClient, countriesQuery),
      loadQuery(queryClient, taxSettingsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(t('Quốc gia và ngày giờ')) }] }),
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
          toast.success(t('Đã lưu cài đặt.'))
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
    setValue('timeFormat', usual.timeFormat, { shouldDirty: true })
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
  const kept = t('Các giá bạn đã nhập giữ nguyên con số, không quy đổi: {before} thành {after}.', {
    before: price(settings),
    after: price(next),
  })
  const rounded =
    currencyDigits < settings.currencyDigits
      ? ` ${t('Tiền tệ mới không có phần lẻ nên các giá được làm tròn: {before} thành {after}.', { before: price(settings, 19.95), after: price(next, 19.95) })}`
      : ''

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={t('Quốc gia và ngày giờ')}
        description={t(
          'Dùng chung cho trang quản trị, file Excel, email và trang bán hàng, dù mở trên máy ở nước nào.',
        )}
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title={t('Quốc gia')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={t('Cửa hàng ở')}
                hint={
                  settings.currencyFixed
                    ? t('Chọn nước thì ngôn ngữ, múi giờ, kiểu ngày và giờ bên dưới đổi theo.')
                    : t('Chọn nước thì tiền tệ, ngôn ngữ, múi giờ, kiểu ngày và giờ đổi theo.')
                }
                options={countryOptions(countries)}
                value={country}
                onValueChange={pickCountry}
                error={errors.country?.message}
              />
              <FormSelectField
                label={t('Tiền tệ')}
                hint={
                  settings.currencyFixed
                    ? t('Đã có đơn hàng hoặc đơn nhập hàng nên không đổi được nữa.')
                    : t('Không đổi được nữa khi đã có đơn đầu tiên.')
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
                ? t('Giá sẽ hiện như {price}.', { price: price(next) })
                : `${kept}${rounded} ${t('Hãy xem lại giá sau khi lưu.')}`}
            </p>
            {country !== oldCountry && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                {usual && `${usual.text} `}
                {t('Sau khi lưu, hãy xem lại trang')}{' '}
                <AreaLink needs="settings.edit" to="/taxes">
                  {t('Thuế')}
                </AreaLink>{' '}
                {t('và')}{' '}
                <AreaLink needs="payments.edit" to="/payments">
                  {t('Thanh toán // the settings')}
                </AreaLink>
                .
              </p>
            )}
          </FormSection>
          <FormSection title={t('Ngôn ngữ')}>
            <FormSelectField
              label={t('Ngôn ngữ cho khách')}
              hint={t(
                'Trang bán hàng mở bằng ngôn ngữ này, và khách đổi được sang ngôn ngữ khác. Email và phiếu giao hàng luôn dùng ngôn ngữ này. Tên sản phẩm, danh mục và cách giao vẫn hiện như bạn đã nhập. Nhân viên chưa chọn ngôn ngữ cho mình cũng thấy trang quản trị bằng ngôn ngữ này, từ lần mở sau.',
              )}
              options={languageOptions}
              control={control}
              name="language"
              error={errors.language?.message}
            />
          </FormSection>
          <FormSection title={t('Múi giờ')}>
            <FormSelectField
              label={t('Múi giờ của cửa hàng')}
              hint={t(
                'Quyết định một ngày bắt đầu lúc nào trong báo cáo và bộ lọc, và giờ bạn nhập cho khuyến mãi.',
              )}
              options={zoneOptions(settings.timezone, timezone)}
              control={control}
              name="timezone"
              error={errors.timezone?.message}
            />
            {timezone !== settings.timezone && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                {t(
                  'Sau khi lưu, báo cáo cũ cũng được chia lại theo ngày của múi giờ mới. Khuyến mãi và lịch đăng bán đã hẹn vẫn chạy đúng thời điểm cũ, nên giờ hiển thị của chúng sẽ khác.',
                )}
              </p>
            )}
          </FormSection>
          <FormSection title={t('Cách hiển thị')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormSelectField
                label={t('Kiểu ngày')}
                options={dateOptions}
                control={control}
                name="dateFormat"
              />
              <FormSelectField
                label={t('Kiểu giờ')}
                options={timeOptions}
                control={control}
                name="timeFormat"
              />
            </div>
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {t('Bây giờ ở cửa hàng là {now}.', { now })}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('Các ô nhập ngày theo thứ tự {order} và giờ 24 tiếng.', {
                order: dateFormat === 'MM/dd/yyyy' ? t('tháng, ngày, năm') : t('ngày, tháng, năm'),
              })}
            </p>
          </FormSection>
        </fieldset>
        <FormFooter
          needs="settings.edit"
          dirty={isDirty}
          saving={save.isPending}
          error={save.error}
          submitLabel={t('Lưu thay đổi')}
          onDiscard={discard}
        />
      </form>
    </div>
  )
}

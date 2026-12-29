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
  languageOptions,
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
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/regional')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, regionQuery),
      loadQuery(queryClient, countriesQuery),
      loadQuery(queryClient, taxSettingsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.country_and_dates()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: RegionalPage,
})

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
          toast.success(m.regional_saved_settings())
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
  const kept = m.regional_prices_you_entered_keep({ before: price(settings), after: price(next) })
  const rounded =
    currencyDigits < settings.currencyDigits
      ? ` ${m.regional_new_currency_has_no_cents({ before: price(settings, 19.95), after: price(next, 19.95) })}`
      : ''

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={m.country_and_dates()}
        description={m.regional_used_in_admin_excel_files()}
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title={m.country()}>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={m.regional_shop_is_in()}
                hint={
                  settings.currencyFixed
                    ? m.regional_choosing_country_also_changes_language()
                    : m.regional_choosing_country_also_changes_currency()
                }
                options={countryOptions(countries)}
                value={country}
                onValueChange={pickCountry}
                error={errors.country?.message}
              />
              <FormSelectField
                label={m.currency()}
                hint={
                  settings.currencyFixed
                    ? m.regional_there_are_orders_or_purchase()
                    : m.regional_this_cant_be_changed()
                }
                options={currencyOptions(countries)}
                disabled={settings.currencyFixed}
                control={control}
                name="currency"
              />
            </div>
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {currency === settings.currency
                ? m.regional_prices_will_look_like({ price: price(next) })
                : `${kept}${rounded} ${m.regional_check_your_prices_after_saving()}`}
            </p>
            {country !== oldCountry && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                {usual && `${usual.text} `}
                {m.regional_after_saving_check_pages()}{' '}
                <AreaLink needs="settings.edit" to="/taxes">
                  {m.tax()}
                </AreaLink>{' '}
                {m.regional_and()}{' '}
                <AreaLink needs="payments.edit" to="/payments">
                  {m.payments()}
                </AreaLink>
                .
              </p>
            )}
          </FormSection>
          <FormSection title={m.language()}>
            <FormSelectField
              label={m.language_for_customers()}
              hint={m.regional_website_opens()}
              options={languageOptions}
              control={control}
              name="language"
            />
          </FormSection>
          <FormSection title={m.time_zone()}>
            <FormSelectField
              label={m.regional_shops_time_zone()}
              hint={m.regional_decides_when_day_starts()}
              options={zoneOptions(settings.timezone, timezone)}
              control={control}
              name="timezone"
            />
            {timezone !== settings.timezone && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                {m.regional_after_saving_old_reports()}
              </p>
            )}
          </FormSection>
          <FormSection title={m.regional_how_its_shown()}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormSelectField
                label={m.date_format()}
                options={dateOptions}
                control={control}
                name="dateFormat"
              />
              <FormSelectField
                label={m.time_format()}
                options={timeOptions}
                control={control}
                name="timeFormat"
              />
            </div>
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {m.regional_its_now_in_shop({ now })}
            </p>
            <p className="text-sm text-muted-foreground">
              {m.regional_boxes_for_dates_have_order({
                order:
                  dateFormat === 'MM/dd/yyyy'
                    ? m.regional_month_day_year()
                    : m.regional_day_month_year(),
              })}
            </p>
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

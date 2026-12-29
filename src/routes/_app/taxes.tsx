import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../components/button'
import { FormCheckboxField, TextField } from '../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../components/icons'
import { FormNumberField } from '../../components/number-input'
import { RecordPicker } from '../../components/record-picker'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allCategoriesQuery } from '../../features/categories/api'
import { countriesQuery } from '../../features/regional/api'
import {
  saveTaxSettings,
  taxFormSchema,
  taxModes,
  taxOf,
  taxSettingsQuery,
  toTaxForm,
  usualTax,
} from '../../features/taxes/api'
import type { TaxMode } from '../../features/taxes/api'
import { useCan } from '../../lib/auth/auth'
import { formatMoney, moneyAmount, moneyDigits } from '../../lib/money'
import { shopRegion } from '../../lib/region'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/taxes')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, taxSettingsQuery),
      loadQuery(queryClient, allCategoriesQuery),
      loadQuery(queryClient, countriesQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.tax()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: TaxesPage,
})

const modes: Record<TaxMode, { label: string; hint: string }> = {
  included: {
    label: m.taxes_prices_include_tax(),
    hint: m.taxes_customers_pay_price_you_list(),
  },
  added: {
    label: m.taxes_prices_dont_include_tax(),
    hint: m.taxes_tax_is_added_to_goods(),
  },
  none: { label: m.no_tax(), hint: m.taxes_orders_have_no_line() },
}
/** 100.000 ₫ or $100.00. */
const exampleAmount = () => moneyAmount(moneyDigits() === 0 ? 100_000 : 100)

function TaxesPage() {
  const { data: settings } = useSuspenseQuery(taxSettingsQuery)
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const { data: countries } = useSuspenseQuery(countriesQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveTaxSettings)
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: taxFormSchema,
    values: toTaxForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (values, _changes, reset, opened) =>
      save.mutate(
        { ...values, seen: opened },
        {
          onSuccess: (saved) => {
            reset(toTaxForm(saved))
            toast.success(m.taxes_saved_tax_settings())
          },
        },
      ),
  })
  const rates = useFieldArray({ control, name: 'categoryRates', keyName: 'key' })
  const [mode, taxName, rate] = useWatch({ control, name: ['mode', 'taxName', 'rate'] })
  const here = countries.find(({ code }) => code === shopRegion().region.country)
  const usual = here && usualTax(here, { mode, taxName, rate })
  const disabled = save.isPending || !canEdit
  const example = exampleAmount()
  const { total, tax } = taxOf(example, mode, rate)

  return (
    <div className="max-w-short space-y-page">
      <PageHeader title={m.tax()} description={m.taxes_applies_to_new_orders()} />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={disabled} className="min-w-0 space-y-page">
          <FormSection title={m.sales()}>
            <Controller
              control={control}
              name="mode"
              render={({ field: { value, onChange, ref, ...field } }) => (
                <RadioGroup
                  {...field}
                  aria-label={m.taxes_prices()}
                  value={value}
                  onValueChange={onChange}
                  className="grid gap-3"
                >
                  {taxModes.map((one) => (
                    <label
                      key={one}
                      htmlFor={`tax-${one}`}
                      className="flex items-start gap-2 text-sm"
                    >
                      <Radio
                        id={`tax-${one}`}
                        value={one}
                        className="mt-0.5"
                        ref={one === value ? ref : undefined}
                      >
                        <RadioIndicator />
                      </Radio>
                      <span>
                        <span className="font-medium">{modes[one].label}</span>
                        <span className="block text-muted-foreground">{modes[one].hint}</span>
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              )}
            />
            {mode !== 'none' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label={m.tax_name()}
                  hint={m.taxes_customers_see_this_name()}
                  autoComplete="off"
                  error={errors.taxName?.message}
                  {...register('taxName')}
                />
                <FormNumberField
                  label={m.taxes_tax_rate()}
                  control={control}
                  name="rate"
                  kind="rate"
                />
              </div>
            )}
            {usual && canEdit && (
              <p className="text-sm text-muted-foreground">
                {usual.text}{' '}
                <button
                  type="button"
                  className="text-link hover:underline"
                  onClick={() => {
                    for (const [field, value] of Object.entries(usual.values)) {
                      setValue(field as keyof typeof usual.values, value, { shouldDirty: true })
                    }
                  }}
                >
                  {m.taxes_fill_it_in()}
                </button>
              </p>
            )}
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              {m.taxes_for_example_for_product({
                price: formatMoney(example),
                total: formatMoney(total),
              })}
              {tax > 0 && m.taxes_of_it_tax({ amount: formatMoney(tax) })}.
            </p>
          </FormSection>
          {mode !== 'none' && (
            <FormSection
              title={m.taxes_rates_by_category()}
              description={m.taxes_for_goods_with_another_rate()}
            >
              {rates.fields.map((one, index) => (
                <div key={one.key} className="flex items-start gap-3">
                  <Controller
                    control={control}
                    name={`categoryRates.${index}.category`}
                    render={({ field: { onChange, ...field } }) => (
                      <RecordPicker
                        label={m.category()}
                        emptyLabel={m.taxes_search_categories()}
                        className="min-w-0 flex-1"
                        options={categories.items}
                        onValueChange={onChange}
                        error={errors.categoryRates?.[index]?.category?.message}
                        {...field}
                        disabled={disabled}
                      />
                    )}
                  />
                  <FormNumberField
                    label={m.taxes_tax_rate()}
                    className="w-28 shrink-0"
                    control={control}
                    name={`categoryRates.${index}.rate`}
                    kind="rate"
                  />
                  <Button
                    variant="ghost"
                    className="mt-label"
                    aria-label={m.taxes_remove_this_category()}
                    onClick={() => rates.remove(index)}
                  >
                    <CloseIcon />
                  </Button>
                </div>
              ))}
              <Button
                className="justify-self-start"
                onClick={() => rates.append({ category: null, rate: '' })}
              >
                <PlusIcon />
                {m.add_category()}
              </Button>
            </FormSection>
          )}
          <FormSection
            title={m.taxes_purchasing()}
            description={m.taxes_new_purchase_orders_start()}
          >
            <FormCheckboxField
              control={control}
              name="purchaseIncluded"
              label={m.purchase_prices_include_tax()}
              hint={m.taxes_turn_this_on_if_suppliers()}
            />
            <FormCheckboxField
              control={control}
              name="purchaseInCost"
              label={m.include_tax_in_cost()}
              hint={m.taxes_turn_this_on_if_shop()}
            />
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

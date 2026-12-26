import { useSuspenseQuery } from '@tanstack/react-query'
import { Controller, useWatch } from 'react-hook-form'

import {
  FormCheckboxField,
  CheckboxGroup,
  ChoiceField,
  TextField,
  TextareaField,
} from '../../components/form-fields'
import { FormFooter, FormSection } from '../../components/record'
import { PickedList, SearchPicker } from '../../components/search-picker'
import { useCanEdit } from '../../lib/auth/auth'
import { useZodForm } from '../../lib/use-zod-form'
import { allGroupsQuery } from '../customers/api'
import { targetSearch } from './api'
import {
  discountFormSchema,
  discountKindLabels,
  discountKinds,
  discountMethodLabels,
  discountMethods,
  valueTypeLabels,
  valueTypes,
} from './model'
import type { DiscountForm as Values, DiscountInput, Target } from './model'

interface DiscountFormProps {
  values: Values
  submitLabel: string
  saving: boolean
  error: Error | null
  /** Always every field: what one means depends on the others. */
  onSubmit: (values: DiscountInput, reset: (saved: Values) => void) => void
}

export function DiscountForm({ values, submitLabel, saving, error, onSubmit }: DiscountFormProps) {
  const { data: groups } = useSuspenseQuery(allGroupsQuery)
  const canEdit = useCanEdit()
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: discountFormSchema,
    values,
    serverError: error,
    onSubmit: (output, _changes, reset) => onSubmit(output, reset),
  })
  const [method, kind, valueType, buysAll, getsAll] = useWatch({
    control,
    name: ['method', 'kind', 'valueType', 'buysAll', 'getsAll'],
  })
  const isBuy = kind === 'buy_x_get_y'

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <div className="min-w-0 space-y-6">
          <FormSection title="Discount">
            <TextField
              label="Name"
              autoComplete="off"
              hint="Customers see this on their order."
              error={errors.title?.message}
              {...register('title')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller
                control={control}
                name="kind"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label="Type"
                    options={discountKinds}
                    labels={discountKindLabels}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
              <Controller
                control={control}
                name="method"
                render={({ field: { onChange, ...field }, fieldState }) => (
                  <ChoiceField
                    label="How customers get it"
                    options={discountMethods}
                    labels={discountMethodLabels}
                    error={fieldState.error?.message}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
              {kind !== 'free_shipping' && (
                <>
                  <Controller
                    control={control}
                    name="valueType"
                    render={({ field: { onChange, ...field } }) => (
                      <ChoiceField
                        label={isBuy ? 'Discount on what they get' : 'Discount'}
                        options={valueTypes}
                        labels={valueTypeLabels}
                        onValueChange={onChange}
                        {...field}
                      />
                    )}
                  />
                  <TextField
                    label={valueType === 'percentage' ? 'Percent off' : 'Amount off'}
                    inputMode="decimal"
                    autoComplete="off"
                    hint={isBuy && valueType === 'percentage' ? '100 makes it free.' : undefined}
                    error={errors.value?.message}
                    {...register('value')}
                  />
                </>
              )}
            </div>
            {method === 'code' && (
              <TextareaField
                label="Codes, one per line"
                rows={2}
                spellCheck={false}
                error={errors.codes?.message}
                {...register('codes')}
              />
            )}
          </FormSection>

          {isBuy && (
            <FormSection title="What the customer buys">
              <TextField
                label="Quantity to buy"
                inputMode="numeric"
                autoComplete="off"
                className="sm:max-w-40"
                error={errors.buysQuantity?.message}
                {...register('buysQuantity')}
              />
              <FormCheckboxField label="Any product" control={control} name="buysAll" />
              {!buysAll && (
                <Controller
                  control={control}
                  name="buys"
                  render={({ field, fieldState }) => (
                    <TargetPicker
                      value={field.value}
                      onValueChange={field.onChange}
                      error={fieldState.error?.message}
                    />
                  )}
                />
              )}
            </FormSection>
          )}

          {(isBuy || kind === 'amount_off_products') && (
            <FormSection title={isBuy ? 'What the customer gets' : 'Discounted products'}>
              {isBuy && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Quantity to get"
                    inputMode="numeric"
                    autoComplete="off"
                    error={errors.getsQuantity?.message}
                    {...register('getsQuantity')}
                  />
                  <TextField
                    label="Times per order"
                    inputMode="numeric"
                    autoComplete="off"
                    hint="Leave empty for no limit."
                    error={errors.usesPerOrder?.message}
                    {...register('usesPerOrder')}
                  />
                </div>
              )}
              <FormCheckboxField label="Any product" control={control} name="getsAll" />
              {!getsAll && (
                <Controller
                  control={control}
                  name="gets"
                  render={({ field, fieldState }) => (
                    <TargetPicker
                      value={field.value}
                      onValueChange={field.onChange}
                      error={fieldState.error?.message}
                    />
                  )}
                />
              )}
              {!isBuy && valueType === 'fixed' && (
                <FormCheckboxField
                  label="Take it off every unit"
                  hint="Otherwise the amount is taken off once per order."
                  control={control}
                  name="perItem"
                />
              )}
            </FormSection>
          )}

          <FormSection title="Requirements" description="Leave empty for none.">
            <div className="grid gap-4 sm:grid-cols-2">
              {!isBuy && (
                <>
                  <TextField
                    label="Minimum purchase"
                    inputMode="numeric"
                    autoComplete="off"
                    error={errors.minSubtotal?.message}
                    {...register('minSubtotal')}
                  />
                  <TextField
                    label="Minimum number of items"
                    inputMode="numeric"
                    autoComplete="off"
                    error={errors.minQuantity?.message}
                    {...register('minQuantity')}
                  />
                </>
              )}
              {kind === 'free_shipping' && (
                <TextField
                  label="Only for shipping up to"
                  inputMode="numeric"
                  autoComplete="off"
                  error={errors.maxShippingPrice?.message}
                  {...register('maxShippingPrice')}
                />
              )}
              <TextField
                label="Total number of uses"
                inputMode="numeric"
                autoComplete="off"
                error={errors.usageLimit?.message}
                {...register('usageLimit')}
              />
            </div>
            <FormCheckboxField label="Once per customer" control={control} name="oncePerCustomer" />
          </FormSection>
        </div>

        <div className="min-w-0 space-y-6">
          <FormSection title="Dates">
            <TextField
              label="Starts"
              type="datetime-local"
              error={errors.startsAt?.message}
              {...register('startsAt')}
            />
            <TextField
              label="Ends"
              type="datetime-local"
              hint="Leave empty to keep it running."
              error={errors.endsAt?.message}
              {...register('endsAt')}
            />
          </FormSection>
          <FormSection title="Works together with">
            <FormCheckboxField label="Product discounts" control={control} name="combinesProduct" />
            <FormCheckboxField label="Order discounts" control={control} name="combinesOrder" />
            <FormCheckboxField label="Free shipping" control={control} name="combinesShipping" />
          </FormSection>
          <FormSection title="Customer groups" description="Choose none to allow everyone.">
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <CheckboxGroup
                  label="Customer groups"
                  options={groups.items}
                  value={field.value}
                  onValueChange={field.onChange}
                  empty="There are no groups yet."
                />
              )}
            />
          </FormSection>
        </div>
      </fieldset>
      <FormFooter dirty={isDirty} saving={saving} error={error} submitLabel={submitLabel} />
    </form>
  )
}

const targetKey = ({ type, id }: Target) => `${type}-${id}`
const targetTypes = { product: 'Product', variant: 'Variant', collection: 'Collection' }

function TargetPicker({
  value,
  onValueChange,
  error,
}: {
  value: Array<Target>
  onValueChange: (value: Array<Target>) => void
  error?: string
}) {
  return (
    <div className="grid gap-2">
      <SearchPicker
        label="Products and collections"
        placeholder="Find a product, variant or collection"
        query={targetSearch}
        items={(targets) => targets}
        option={(target) => ({
          key: targetKey(target),
          label: target.label,
          detail: targetTypes[target.type],
        })}
        exclude={value.map(targetKey)}
        onPick={(target) => onValueChange([...value, target])}
        error={error}
      />
      <PickedList
        items={value}
        option={(target) => ({ key: targetKey(target), label: target.label })}
        onRemove={(target) =>
          onValueChange(value.filter((other) => targetKey(other) !== targetKey(target)))
        }
      />
    </div>
  )
}

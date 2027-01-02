import { Controller, useWatch } from 'react-hook-form'

import { FormDateField } from '../../../../components/date-field'
import {
  FormCheckboxField,
  FormChoiceField,
  TextField,
  TextareaField,
} from '../../../../components/form-fields'
import { FormNumberField } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { PickedList, SearchPicker } from '../../../../components/search-picker'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
import { GroupsField } from '../../../../features/customers/groups-field'
import { createCollection } from '../../../../features/collections/collection-dialog'
import { targetSearch } from '../../../../features/discounts/api'
import {
  canCap,
  discountFormSchema,
  discountKindLabels,
  discountKinds,
  discountMethodLabels,
  discountMethods,
  valueTypeLabels,
  valueTypes,
} from '../../../../features/discounts/model'
import type {
  Discount,
  DiscountForm as Values,
  DiscountInput,
  Target,
} from '../../../../features/discounts/model'
import { m } from '../../../../lib/text'

export function DiscountForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, DiscountInput, Discount>) {
  const canEdit = useCan('discounts.edit')
  const {
    register,
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({ schema: discountFormSchema, values, record, serverError: error, onSubmit })
  const [method, kind, valueType, buysAll, getsAll] = useWatch({
    control,
    name: ['method', 'kind', 'valueType', 'buysAll', 'getsAll'],
  })
  const isBuy = kind === 'buy_x_get_y'

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <div className="min-w-0 space-y-page">
          <FormSection title={m.amount_off()}>
            <TextField
              label={m.name()}
              autoComplete="off"
              hint={m.discounts_customers_see_this_name()}
              error={errors.title?.message}
              {...register('title')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormChoiceField
                label={m.type()}
                options={discountKinds}
                labels={discountKindLabels}
                control={control}
                name="kind"
              />
              <FormChoiceField
                label={m.how_its_applied()}
                options={discountMethods}
                labels={discountMethodLabels}
                error={errors.method?.message}
                control={control}
                name="method"
              />
              {kind !== 'free_shipping' && (
                <>
                  <FormChoiceField
                    label={isBuy ? m.discounts_on_what_they_get() : m.amount_off()}
                    options={valueTypes}
                    labels={valueTypeLabels}
                    control={control}
                    name="valueType"
                  />
                  <FormNumberField
                    label={
                      valueType === 'percentage'
                        ? m.discounts_percentage_off()
                        : m.discounts_amount_off()
                    }
                    hint={
                      isBuy && valueType === 'percentage'
                        ? m.discounts_enter_100_to_give()
                        : undefined
                    }
                    control={control}
                    name="value"
                    kind={valueType === 'percentage' ? 'percent' : 'money'}
                  />
                </>
              )}
              {canCap({ kind, valueType }) && (
                <FormNumberField
                  label={m.maximum_discount()}
                  hint={m.discounts_maximum_is_per_order()}
                  control={control}
                  name="maxDiscount"
                  kind="money"
                />
              )}
            </div>
            {method === 'code' && (
              <TextareaField
                label={m.discounts_codes_one_per_line()}
                rows={2}
                spellCheck={false}
                error={errors.codes?.message}
                {...register('codes')}
              />
            )}
          </FormSection>

          {isBuy && (
            <FormSection title={m.discounts_what_customers_buy()}>
              <FormNumberField
                label={m.discounts_quantity_to_buy()}
                className="sm:max-w-40"
                control={control}
                name="buysQuantity"
              />
              <FormCheckboxField
                label={m.discounts_any_product()}
                control={control}
                name="buysAll"
              />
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
            <FormSection title={isBuy ? m.discounts_what_customers_get() : m.discounted_products()}>
              {isBuy && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormNumberField
                    label={m.discounts_quantity_they_get()}
                    control={control}
                    name="getsQuantity"
                  />
                  <FormNumberField
                    label={m.uses_per_order()}
                    hint={m.discounts_leave_it_empty()}
                    control={control}
                    name="usesPerOrder"
                  />
                </div>
              )}
              <FormCheckboxField
                label={m.discounts_any_product()}
                control={control}
                name="getsAll"
              />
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
                  label={m.off_each_product()}
                  hint={m.discounts_if_this_is_off_amount()}
                  control={control}
                  name="perItem"
                />
              )}
            </FormSection>
          )}

          <FormSection
            title={m.conditions()}
            description={m.discounts_leave_it_empty_if_you_dont()}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {!isBuy && (
                <>
                  <FormNumberField
                    label={m.minimum_order_value()}
                    control={control}
                    name="minSubtotal"
                    kind="money"
                  />
                  <FormNumberField
                    label={m.discounts_minimum_number_of_items()}
                    control={control}
                    name="minQuantity"
                  />
                </>
              )}
              {kind === 'free_shipping' && (
                <FormNumberField
                  label={m.discounts_only_covers_shipping_fees_up()}
                  control={control}
                  name="maxShippingPrice"
                  kind="money"
                />
              )}
              <FormNumberField label={m.total_uses()} control={control} name="usageLimit" />
            </div>
            <FormCheckboxField
              label={m.once_per_customer()}
              control={control}
              name="oncePerCustomer"
            />
          </FormSection>
        </div>

        <div className="min-w-0 space-y-page">
          <FormSection title={m.discounts_dates()}>
            <FormDateField label={m.start()} pickedTime="00:00" control={control} name="startsAt" />
            <FormDateField
              label={m.end()}
              pickedTime="23:59"
              control={control}
              name="endsAt"
              hint={m.discounts_leave_it_empty_if_it_has_no_end()}
            />
          </FormSection>
          <FormSection title={m.discounts_combines_with()}>
            <div className="grid gap-2">
              <FormCheckboxField
                label={m.discounts_product_discounts()}
                control={control}
                name="combinesProduct"
              />
              <FormCheckboxField
                label={m.discounts_order_discounts()}
                control={control}
                name="combinesOrder"
              />
              <FormCheckboxField
                label={m.discounts_free_shipping()}
                control={control}
                name="combinesShipping"
              />
            </div>
          </FormSection>
          <FormSection
            title={m.customer_groups()}
            description={m.discounts_without_group_every_customer()}
          >
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <GroupsField
                  label={m.customer_groups()}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>
      </fieldset>
      <FormFooter
        needs="discounts.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}

const targetKey = ({ type, id }: Target) => `${type}-${id}`
const targetTypes = {
  product: m.product(),
  variant: m.variant(),
  collection: m.collection(),
}

function TargetPicker({
  value,
  onValueChange,
  error,
}: {
  value: Array<Target>
  onValueChange: (value: Array<Target>) => void
  error?: string
}) {
  const canAddCollection = useCan('products.edit')
  return (
    <div className="grid gap-2">
      <SearchPicker
        label={m.discounts_products_and_collections()}
        placeholder={m.discounts_search_products_variants_or_collections()}
        query={targetSearch}
        items={(targets) => targets}
        option={(target) => ({
          key: targetKey(target),
          label: target.label,
          detail: targetTypes[target.type],
        })}
        exclude={value.map(targetKey)}
        onPick={(target) => onValueChange([...value, target])}
        create={
          canAddCollection
            ? {
                ...createCollection,
                exists: ({ type, label }, q) =>
                  type === 'collection' && label.toLowerCase() === q.toLowerCase(),
                onPick: ({ id, title }) =>
                  onValueChange([...value, { type: 'collection', id, label: title }]),
              }
            : undefined
        }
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

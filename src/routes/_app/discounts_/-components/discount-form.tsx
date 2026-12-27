import { Controller, useWatch } from 'react-hook-form'

import { FormDateField } from '../../../../components/date-field'
import {
  FormCheckboxField,
  ChoiceField,
  TextField,
  TextareaField,
} from '../../../../components/form-fields'
import { FormNumberField } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { PickedList, SearchPicker } from '../../../../components/search-picker'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import { GroupsField } from '../../../../features/customers/groups-field'
import { createCollection } from '../../../../features/collections/collection-dialog'
import { targetSearch } from '../../../../features/discounts/api'
import {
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

interface DiscountFormProps {
  values: Values
  /** The one being edited. */
  record?: Discount
  submitLabel: string
  saving: boolean
  error: Error | null
  /** Always every field: what one means depends on the others. */
  onSubmit: (
    values: DiscountInput,
    reset: (saved: Values) => void,
    opened: Discount | undefined,
  ) => void
}

export function DiscountForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: DiscountFormProps) {
  const canEdit = useCan('discounts.edit')
  const {
    register,
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: discountFormSchema,
    values,
    record,
    serverError: error,
    onSubmit: (output, _changes, reset, opened) => onSubmit(output, reset, opened),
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
        className="grid min-w-0 items-start gap-page lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <div className="min-w-0 space-y-page">
          <FormSection title="Mức giảm">
            <TextField
              label="Tên"
              autoComplete="off"
              hint="Khách thấy tên này trên đơn hàng."
              error={errors.title?.message}
              {...register('title')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller
                control={control}
                name="kind"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label="Loại"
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
                    label="Cách áp dụng"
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
                        label={isBuy ? 'Mức giảm cho hàng được tặng' : 'Mức giảm'}
                        options={valueTypes}
                        labels={valueTypeLabels}
                        onValueChange={onChange}
                        {...field}
                      />
                    )}
                  />
                  <FormNumberField
                    label={valueType === 'percentage' ? 'Giảm (%)' : 'Số tiền giảm'}
                    hint={
                      isBuy && valueType === 'percentage' ? 'Nhập 100 để tặng miễn phí.' : undefined
                    }
                    error={errors.value?.message}
                    control={control}
                    name="value"
                    kind={valueType === 'percentage' ? 'percent' : 'money'}
                  />
                </>
              )}
            </div>
            {method === 'code' && (
              <TextareaField
                label="Mã giảm giá, mỗi dòng một mã"
                rows={2}
                spellCheck={false}
                error={errors.codes?.message}
                {...register('codes')}
              />
            )}
          </FormSection>

          {isBuy && (
            <FormSection title="Khách phải mua">
              <FormNumberField
                label="Số lượng phải mua"
                className="sm:max-w-40"
                error={errors.buysQuantity?.message}
                control={control}
                name="buysQuantity"
              />
              <FormCheckboxField label="Mọi sản phẩm" control={control} name="buysAll" />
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
            <FormSection title={isBuy ? 'Khách được nhận' : 'Sản phẩm được giảm'}>
              {isBuy && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormNumberField
                    label="Số lượng được nhận"
                    error={errors.getsQuantity?.message}
                    control={control}
                    name="getsQuantity"
                  />
                  <FormNumberField
                    label="Số lần mỗi đơn"
                    hint="Để trống nếu không giới hạn."
                    error={errors.usesPerOrder?.message}
                    control={control}
                    name="usesPerOrder"
                  />
                </div>
              )}
              <FormCheckboxField label="Mọi sản phẩm" control={control} name="getsAll" />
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
                  label="Giảm trên từng sản phẩm"
                  hint="Nếu không chọn, số tiền chỉ được giảm một lần mỗi đơn."
                  control={control}
                  name="perItem"
                />
              )}
            </FormSection>
          )}

          <FormSection title="Điều kiện" description="Để trống nếu không cần.">
            <div className="grid gap-4 sm:grid-cols-2">
              {!isBuy && (
                <>
                  <FormNumberField
                    label="Giá trị đơn tối thiểu"
                    error={errors.minSubtotal?.message}
                    control={control}
                    name="minSubtotal"
                    kind="money"
                  />
                  <FormNumberField
                    label="Số sản phẩm tối thiểu"
                    error={errors.minQuantity?.message}
                    control={control}
                    name="minQuantity"
                  />
                </>
              )}
              {kind === 'free_shipping' && (
                <FormNumberField
                  label="Chỉ áp dụng cho phí vận chuyển đến"
                  error={errors.maxShippingPrice?.message}
                  control={control}
                  name="maxShippingPrice"
                  kind="money"
                />
              )}
              <FormNumberField
                label="Tổng số lượt dùng"
                error={errors.usageLimit?.message}
                control={control}
                name="usageLimit"
              />
            </div>
            <FormCheckboxField label="Mỗi khách một lần" control={control} name="oncePerCustomer" />
          </FormSection>
        </div>

        <div className="min-w-0 space-y-page">
          <FormSection title="Thời gian">
            <FormDateField
              label="Bắt đầu"
              pickedTime="00:00"
              control={control}
              name="startsAt"
              error={errors.startsAt?.message}
            />
            <FormDateField
              label="Kết thúc"
              pickedTime="23:59"
              control={control}
              name="endsAt"
              hint="Để trống nếu không có ngày kết thúc."
              error={errors.endsAt?.message}
            />
          </FormSection>
          <FormSection title="Dùng chung với">
            <div className="grid gap-2">
              <FormCheckboxField
                label="Khuyến mãi sản phẩm"
                control={control}
                name="combinesProduct"
              />
              <FormCheckboxField
                label="Khuyến mãi đơn hàng"
                control={control}
                name="combinesOrder"
              />
              <FormCheckboxField
                label="Miễn phí vận chuyển"
                control={control}
                name="combinesShipping"
              />
            </div>
          </FormSection>
          <FormSection
            title="Nhóm khách hàng"
            description="Không chọn nhóm nào thì mọi khách đều dùng được."
          >
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <GroupsField
                  label="Nhóm khách hàng"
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
const targetTypes = { product: 'Sản phẩm', variant: 'Biến thể', collection: 'Bộ sưu tập' }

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
        label="Sản phẩm và bộ sưu tập"
        placeholder="Tìm sản phẩm, biến thể hoặc bộ sưu tập"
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

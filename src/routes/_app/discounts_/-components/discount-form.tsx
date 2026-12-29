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
import { t } from '../../../../lib/text'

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
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <div className="min-w-0 space-y-page">
          <FormSection title={t('Mức giảm')}>
            <TextField
              label={t('Tên')}
              autoComplete="off"
              hint={t('Khách thấy tên này trên đơn hàng.')}
              error={errors.title?.message}
              {...register('title')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller
                control={control}
                name="kind"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label={t('Loại')}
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
                    label={t('Cách áp dụng')}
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
                        label={isBuy ? t('Mức giảm cho hàng được tặng') : t('Mức giảm')}
                        options={valueTypes}
                        labels={valueTypeLabels}
                        onValueChange={onChange}
                        {...field}
                      />
                    )}
                  />
                  <FormNumberField
                    label={valueType === 'percentage' ? t('Giảm (%)') : t('Số tiền giảm')}
                    hint={
                      isBuy && valueType === 'percentage'
                        ? t('Nhập 100 để tặng miễn phí.')
                        : undefined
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
                label={t('Mã giảm giá, mỗi dòng một mã')}
                rows={2}
                spellCheck={false}
                error={errors.codes?.message}
                {...register('codes')}
              />
            )}
          </FormSection>

          {isBuy && (
            <FormSection title={t('Khách phải mua')}>
              <FormNumberField
                label={t('Số lượng phải mua')}
                className="sm:max-w-40"
                error={errors.buysQuantity?.message}
                control={control}
                name="buysQuantity"
              />
              <FormCheckboxField label={t('Mọi sản phẩm')} control={control} name="buysAll" />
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
            <FormSection title={isBuy ? t('Khách được nhận') : t('Sản phẩm được giảm')}>
              {isBuy && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormNumberField
                    label={t('Số lượng được nhận')}
                    error={errors.getsQuantity?.message}
                    control={control}
                    name="getsQuantity"
                  />
                  <FormNumberField
                    label={t('Số lần mỗi đơn')}
                    hint={t('Để trống nếu không giới hạn.')}
                    error={errors.usesPerOrder?.message}
                    control={control}
                    name="usesPerOrder"
                  />
                </div>
              )}
              <FormCheckboxField label={t('Mọi sản phẩm')} control={control} name="getsAll" />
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
                  label={t('Giảm trên từng sản phẩm')}
                  hint={t('Nếu không chọn, số tiền chỉ được giảm một lần mỗi đơn.')}
                  control={control}
                  name="perItem"
                />
              )}
            </FormSection>
          )}

          <FormSection title={t('Điều kiện')} description={t('Để trống nếu không cần.')}>
            <div className="grid gap-4 sm:grid-cols-2">
              {!isBuy && (
                <>
                  <FormNumberField
                    label={t('Giá trị đơn tối thiểu')}
                    error={errors.minSubtotal?.message}
                    control={control}
                    name="minSubtotal"
                    kind="money"
                  />
                  <FormNumberField
                    label={t('Số sản phẩm tối thiểu')}
                    error={errors.minQuantity?.message}
                    control={control}
                    name="minQuantity"
                  />
                </>
              )}
              {kind === 'free_shipping' && (
                <FormNumberField
                  label={t('Chỉ áp dụng cho phí vận chuyển đến')}
                  error={errors.maxShippingPrice?.message}
                  control={control}
                  name="maxShippingPrice"
                  kind="money"
                />
              )}
              <FormNumberField
                label={t('Tổng số lượt dùng')}
                error={errors.usageLimit?.message}
                control={control}
                name="usageLimit"
              />
            </div>
            <FormCheckboxField
              label={t('Mỗi khách một lần')}
              control={control}
              name="oncePerCustomer"
            />
          </FormSection>
        </div>

        <div className="min-w-0 space-y-page">
          <FormSection title={t('Thời gian // of a discount')}>
            <FormDateField
              label={t('Bắt đầu')}
              pickedTime="00:00"
              control={control}
              name="startsAt"
              error={errors.startsAt?.message}
            />
            <FormDateField
              label={t('Kết thúc')}
              pickedTime="23:59"
              control={control}
              name="endsAt"
              hint={t('Để trống nếu không có ngày kết thúc.')}
              error={errors.endsAt?.message}
            />
          </FormSection>
          <FormSection title={t('Dùng chung với')}>
            <div className="grid gap-2">
              <FormCheckboxField
                label={t('Khuyến mãi sản phẩm')}
                control={control}
                name="combinesProduct"
              />
              <FormCheckboxField
                label={t('Khuyến mãi đơn hàng')}
                control={control}
                name="combinesOrder"
              />
              <FormCheckboxField
                label={t('Miễn phí vận chuyển')}
                control={control}
                name="combinesShipping"
              />
            </div>
          </FormSection>
          <FormSection
            title={t('Nhóm khách hàng')}
            description={t('Không chọn nhóm nào thì mọi khách đều dùng được.')}
          >
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <GroupsField
                  label={t('Nhóm khách hàng')}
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
  product: t('Sản phẩm // one'),
  variant: t('Biến thể // one'),
  collection: t('Bộ sưu tập // one'),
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
        label={t('Sản phẩm và bộ sưu tập')}
        placeholder={t('Tìm sản phẩm, biến thể hoặc bộ sưu tập')}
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

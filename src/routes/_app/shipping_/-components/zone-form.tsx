import { Controller, useFieldArray, useWatch } from 'react-hook-form'
import type { Control, FieldErrors, UseFormRegister } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormCheckboxField, ChoiceField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormNumberField } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import { CityField } from '../../../../features/customers/city-field'
import {
  blankMethod,
  rateBases,
  rateBasisLabels,
  zoneFormSchema,
} from '../../../../features/shipping/model'
import type { Zone, ZoneForm as Values, ZoneInput } from '../../../../features/shipping/model'

interface ZoneFormProps {
  values: Values
  /** The one being edited. */
  record?: Zone
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: ZoneInput,
    changes: Partial<ZoneInput>,
    reset: (saved: Values) => void,
    opened: Zone | undefined,
  ) => void
}

export function ZoneForm({ values, record, submitLabel, saving, error, onSubmit }: ZoneFormProps) {
  const canEdit = useCan('settings.edit')
  const {
    register,
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({ schema: zoneFormSchema, values, record, serverError: error, onSubmit })
  const regions = useFieldArray({ control, name: 'regions', keyName: 'key' })
  const typed = useWatch({ control, name: 'regions' })
  const methods = useFieldArray({ control, name: 'methods', keyName: 'key' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="max-w-4xl min-w-0 space-y-6">
        <FormSection
          title="Khu vực"
          description="Nơi áp dụng các phương thức vận chuyển này. Nơi cụ thể hơn được ưu tiên."
        >
          <TextField
            label="Tên"
            autoComplete="off"
            className="sm:max-w-sm"
            error={errors.name?.message}
            {...register('name')}
          />
          {regions.fields.map((region, index) => (
            <div key={region.key} className="flex items-start gap-3">
              <TextField
                label="Mã quốc gia"
                placeholder="VN"
                autoComplete="off"
                className="w-32"
                error={errors.regions?.[index]?.country?.message}
                {...register(`regions.${index}.country`)}
              />
              <Controller
                control={control}
                name={`regions.${index}.city`}
                render={({ field: { onChange, ...field } }) => (
                  <CityField
                    country={typed[index]?.country ?? ''}
                    placeholder="Cả nước"
                    className="min-w-0 flex-1"
                    onValueChange={onChange}
                    error={errors.regions?.[index]?.city?.message}
                    {...field}
                  />
                )}
              />
              <Button
                variant="ghost"
                className="mt-5"
                aria-label="Bỏ nơi này"
                onClick={() => regions.remove(index)}
              >
                <CloseIcon />
              </Button>
            </div>
          ))}
          {errors.regions?.message && (
            <p role="alert" className="text-xs text-danger">
              {errors.regions.message}
            </p>
          )}
          <Button
            size="sm"
            className="justify-self-start"
            onClick={() => regions.append({ country: 'VN', city: '' })}
          >
            <PlusIcon />
            Thêm nơi
          </Button>
        </FormSection>

        {methods.fields.map((method, index) => (
          <MethodSection
            key={method.key}
            index={index}
            control={control}
            register={register}
            errors={errors.methods?.[index]}
            onRemove={() => methods.remove(index)}
          />
        ))}
        <Button onClick={() => methods.append(blankMethod)}>
          <PlusIcon />
          Thêm phương thức vận chuyển
        </Button>
      </fieldset>
      <div className="max-w-4xl">
        <FormFooter
          needs="settings.edit"
          dirty={isDirty}
          saving={saving}
          error={error}
          submitLabel={submitLabel}
          onDiscard={discard}
        />
      </div>
    </form>
  )
}

function MethodSection({
  index,
  control,
  register,
  errors,
  onRemove,
}: {
  index: number
  control: Control<Values, unknown, ZoneInput>
  register: UseFormRegister<Values>
  errors: FieldErrors<Values['methods'][number]> | undefined
  onRemove: () => void
}) {
  const method = `methods.${index}` as const
  const rates = useFieldArray({ control, name: `${method}.rates`, keyName: 'key' })
  const [name, basis] = useWatch({ control, name: [`${method}.name`, `${method}.rateBasis`] })
  const steps = basis === 'flat' ? rates.fields.slice(0, 1) : rates.fields

  return (
    <FormSection
      title={name || 'Phương thức vận chuyển mới'}
      actions={
        <Button variant="ghost" size="sm" onClick={onRemove}>
          Bỏ phương thức
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Tên"
          autoComplete="off"
          error={errors?.name?.message}
          {...register(`${method}.name`)}
        />
        <Controller
          control={control}
          name={`${method}.rateBasis`}
          render={({ field: { onChange, ...field } }) => (
            <ChoiceField
              label="Cách tính phí"
              options={rateBases}
              labels={rateBasisLabels}
              onValueChange={onChange}
              {...field}
            />
          )}
        />
      </div>
      {steps.map((rate, step) => (
        <div key={rate.key} className="flex items-start gap-3">
          {basis !== 'flat' && (
            <FormNumberField
              label={basis === 'weight' ? 'Từ cân nặng (g)' : 'Từ giá trị'}
              className="w-40"
              // The first step always starts at zero.
              readOnly={step === 0}
              error={errors?.rates?.[step]?.fromValue?.message}
              control={control}
              name={`${method}.rates.${step}.fromValue`}
              kind={basis === 'weight' ? 'whole' : 'money'}
            />
          )}
          <FormNumberField
            label="Phí vận chuyển"
            className="w-48"
            hint={step > 0 ? 'Để trống nếu không giao.' : undefined}
            error={errors?.rates?.[step]?.price?.message}
            control={control}
            name={`${method}.rates.${step}.price`}
            kind="money"
          />
          {step > 0 && (
            <Button
              variant="ghost"
              className="mt-5"
              aria-label="Bỏ giá này"
              onClick={() => rates.remove(step)}
            >
              <CloseIcon />
            </Button>
          )}
        </div>
      ))}
      {basis !== 'flat' && (
        <Button
          size="sm"
          className="justify-self-start"
          onClick={() => rates.append({ fromValue: '', price: '' })}
        >
          <PlusIcon />
          Thêm giá
        </Button>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <FormNumberField
          label="Miễn phí từ"
          hint="Giá trị hàng sau khuyến mãi."
          error={errors?.freeFrom?.message}
          control={control}
          name={`${method}.freeFrom`}
          kind="money"
        />
        <FormNumberField
          label="Giao nhanh nhất (ngày)"
          error={errors?.minDays?.message}
          control={control}
          name={`${method}.minDays`}
        />
        <FormNumberField
          label="Giao chậm nhất (ngày)"
          error={errors?.maxDays?.message}
          control={control}
          name={`${method}.maxDays`}
        />
      </div>
      <FormCheckboxField
        label="Cho khách chọn phương thức này"
        control={control}
        name={`${method}.active`}
      />
    </FormSection>
  )
}

import { Controller, useFieldArray, useWatch } from 'react-hook-form'
import type { Control, FieldErrors, UseFormRegister } from 'react-hook-form'

import { Button } from '../../components/button'
import { FormCheckboxField, ChoiceField, TextField } from '../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../components/icons'
import { FormFooter, FormSection } from '../../components/record'
import { useCanEdit } from '../../lib/auth/auth'
import { useZodForm } from '../../lib/use-zod-form'
import { blankMethod, rateBases, rateBasisLabels, zoneFormSchema } from './model'
import type { ZoneForm as Values, ZoneInput } from './model'

interface ZoneFormProps {
  values: Values
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (values: ZoneInput, changes: Partial<ZoneInput>, reset: (saved: Values) => void) => void
}

export function ZoneForm({ values, submitLabel, saving, error, onSubmit }: ZoneFormProps) {
  const canEdit = useCanEdit()
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({ schema: zoneFormSchema, values, serverError: error, onSubmit })
  const regions = useFieldArray({ control, name: 'regions', keyName: 'key' })
  const methods = useFieldArray({ control, name: 'methods', keyName: 'key' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="max-w-4xl min-w-0 space-y-6">
        <FormSection
          title="Zone"
          description="Where these shipping methods apply. The most specific place wins."
        >
          <TextField
            label="Name"
            autoComplete="off"
            className="sm:max-w-sm"
            error={errors.name?.message}
            {...register('name')}
          />
          {regions.fields.map((region, index) => (
            <div key={region.key} className="flex items-start gap-3">
              <TextField
                label="Country code"
                placeholder="VN"
                autoComplete="off"
                className="w-32"
                error={errors.regions?.[index]?.country?.message}
                {...register(`regions.${index}.country`)}
              />
              <TextField
                label="City or province"
                placeholder="The whole country"
                autoComplete="off"
                className="min-w-0 flex-1"
                hint={index === 0 ? 'Spelled exactly as in the addresses.' : undefined}
                error={errors.regions?.[index]?.city?.message}
                {...register(`regions.${index}.city`)}
              />
              <Button
                variant="ghost"
                className="mt-5"
                aria-label="Remove this place"
                onClick={() => regions.remove(index)}
              >
                <CloseIcon />
              </Button>
            </div>
          ))}
          {errors.regions?.message && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errors.regions.message}
            </p>
          )}
          <Button
            size="sm"
            className="justify-self-start"
            onClick={() => regions.append({ country: 'VN', city: '' })}
          >
            <PlusIcon />
            Add place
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
          Add shipping method
        </Button>
      </fieldset>
      <div className="max-w-4xl">
        <FormFooter dirty={isDirty} saving={saving} error={error} submitLabel={submitLabel} />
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
      title={name || 'New shipping method'}
      actions={
        <Button variant="ghost" size="sm" onClick={onRemove}>
          Remove method
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Name"
          autoComplete="off"
          error={errors?.name?.message}
          {...register(`${method}.name`)}
        />
        <Controller
          control={control}
          name={`${method}.rateBasis`}
          render={({ field: { onChange, ...field } }) => (
            <ChoiceField
              label="Price"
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
            <TextField
              label={basis === 'weight' ? 'From weight (g)' : 'From value'}
              inputMode="numeric"
              autoComplete="off"
              className="w-40"
              // The first step always starts at zero.
              readOnly={step === 0}
              error={errors?.rates?.[step]?.fromValue?.message}
              {...register(`${method}.rates.${step}.fromValue`)}
            />
          )}
          <TextField
            label="Shipping price"
            inputMode="numeric"
            autoComplete="off"
            className="w-48"
            hint={step > 0 ? 'Leave empty to not deliver.' : undefined}
            error={errors?.rates?.[step]?.price?.message}
            {...register(`${method}.rates.${step}.price`)}
          />
          {step > 0 && (
            <Button
              variant="ghost"
              className="mt-5"
              aria-label="Remove this price"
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
          Add price
        </Button>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          label="Free from"
          inputMode="numeric"
          autoComplete="off"
          hint="Value of the goods after discounts."
          error={errors?.freeFrom?.message}
          {...register(`${method}.freeFrom`)}
        />
        <TextField
          label="Shortest delivery (days)"
          inputMode="numeric"
          autoComplete="off"
          error={errors?.minDays?.message}
          {...register(`${method}.minDays`)}
        />
        <TextField
          label="Longest delivery (days)"
          inputMode="numeric"
          autoComplete="off"
          error={errors?.maxDays?.message}
          {...register(`${method}.maxDays`)}
        />
      </div>
      <FormCheckboxField
        label="Offer this method to customers"
        control={control}
        name={`${method}.active`}
      />
    </FormSection>
  )
}

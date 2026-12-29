import { Controller, useFieldArray, useWatch } from 'react-hook-form'
import type { Control, FieldErrors, UseFormRegister } from 'react-hook-form'

import { Button } from '../../../../components/button'
import {
  ErrorText,
  FormCheckboxField,
  FormChoiceField,
  SelectField,
  TextField,
} from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormNumberField } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { useCan } from '../../../../lib/auth/auth'
import { shopCountry } from '../../../../lib/region'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
import { countryOptions, placeParts } from '../../../../features/customers/address'
import { PlaceField } from '../../../../features/customers/place-field'
import {
  blankMethod,
  rateBases,
  rateBasisLabels,
  zoneFormSchema,
} from '../../../../features/shipping/model'
import type { Zone, ZoneForm as Values, ZoneInput } from '../../../../features/shipping/model'
import { m } from '../../../../lib/text'

export function ZoneForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, ZoneInput, Zone>) {
  const canEdit = useCan('settings.edit')
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    formState: { errors, isDirty },
  } = useZodForm({ schema: zoneFormSchema, values, record, serverError: error, onSubmit })
  const regions = useFieldArray({ control, name: 'regions', keyName: 'key' })
  const typed = useWatch({ control, name: 'regions' })
  const methods = useFieldArray({ control, name: 'methods', keyName: 'key' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-page">
        <FormSection
          title={m.shipping_zone()}
          description={m.shipping_where_these_shipping_methods_apply()}
        >
          <TextField
            label={m.name()}
            autoComplete="off"
            className="sm:max-w-sm"
            error={errors.name?.message}
            {...register('name')}
          />
          {regions.fields.map((region, index) => {
            const country = typed[index]?.country ?? region.country
            // Everywhere else has no places to choose from, and neither does Singapore.
            const hasPlaces =
              country !== '*' &&
              placeParts(country).some((part) => part === 'state' || part === 'city')
            return (
              <div key={region.key} className="flex items-start gap-3">
                <Controller
                  control={control}
                  name={`regions.${index}.country`}
                  render={({ field: { onChange, ...field } }) => (
                    <SelectField
                      label={m.country()}
                      className="min-w-0 flex-1"
                      options={[
                        { value: '*', label: m.shipping_everywhere_else() },
                        ...countryOptions(),
                      ]}
                      onValueChange={(next) => {
                        onChange(next)
                        setValue(`regions.${index}.city`, '')
                      }}
                      {...field}
                    />
                  )}
                />
                {hasPlaces ? (
                  <Controller
                    control={control}
                    name={`regions.${index}.city`}
                    render={({ field: { onChange, ...field } }) => (
                      <PlaceField
                        country={country}
                        placeholder={m.shipping_whole_country()}
                        className="min-w-0 flex-1"
                        onValueChange={onChange}
                        error={errors.regions?.[index]?.city?.message}
                        {...field}
                      />
                    )}
                  />
                ) : (
                  <div className="flex-1" />
                )}
                <Button
                  variant="ghost"
                  className="mt-label"
                  aria-label={m.shipping_remove_this_place()}
                  onClick={() => regions.remove(index)}
                >
                  <CloseIcon />
                </Button>
              </div>
            )
          })}
          <ErrorText>{errors.regions?.message}</ErrorText>
          <Button
            className="justify-self-start"
            onClick={() => regions.append({ country: shopCountry(), city: '' })}
          >
            <PlusIcon />
            {m.shipping_add_place()}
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
          {m.shipping_add_shipping_method()}
        </Button>
      </fieldset>
      <FormFooter
        needs="settings.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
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
      title={name || m.shipping_new_shipping_method()}
      actions={
        <Button variant="ghost" size="sm" className="flush-r" onClick={onRemove}>
          {m.shipping_remove_method()}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={m.name()}
          autoComplete="off"
          error={errors?.name?.message}
          {...register(`${method}.name`)}
        />
        <FormChoiceField
          label={m.how_fee_is_set()}
          options={rateBases}
          labels={rateBasisLabels}
          control={control}
          name={`${method}.rateBasis`}
        />
      </div>
      {steps.map((rate, step) => (
        <div key={rate.key} className="flex items-start gap-3">
          {basis !== 'flat' && (
            <FormNumberField
              label={basis === 'weight' ? m.shipping_from_weight_g() : m.shipping_from_value()}
              className="w-40"
              // The first step always starts at zero.
              readOnly={step === 0}
              control={control}
              name={`${method}.rates.${step}.fromValue`}
              kind={basis === 'weight' ? 'whole' : 'money'}
            />
          )}
          <FormNumberField
            label={m.shipping_fee()}
            className="w-48"
            hint={step > 0 ? m.shipping_leave_empty_if_you_dont() : undefined}
            control={control}
            name={`${method}.rates.${step}.price`}
            kind="money"
          />
          {step > 0 && (
            <Button
              variant="ghost"
              className="mt-label"
              aria-label={m.shipping_remove_this_price()}
              onClick={() => rates.remove(step)}
            >
              <CloseIcon />
            </Button>
          )}
        </div>
      ))}
      {basis !== 'flat' && (
        <Button
          className="justify-self-start"
          onClick={() => rates.append({ fromValue: '', price: '' })}
        >
          <PlusIcon />
          {m.shipping_add_price()}
        </Button>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <FormNumberField
          label={m.free_from()}
          hint={m.shipping_value_of_goods_after_discounts()}
          control={control}
          name={`${method}.freeFrom`}
          kind="money"
        />
        <FormNumberField
          label={m.shipping_fastest_delivery_days()}
          control={control}
          name={`${method}.minDays`}
        />
        <FormNumberField
          label={m.shipping_slowest_delivery_days()}
          control={control}
          name={`${method}.maxDays`}
        />
      </div>
      <FormCheckboxField
        label={m.shipping_customers_can_choose_this_method()}
        control={control}
        name={`${method}.active`}
      />
    </FormSection>
  )
}

import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormCheckboxField, FormChoiceField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormFooter, FormSection } from '../../../../components/record'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
import { AddressFields } from '../../../../features/customers/address-fields'
import { GroupsField } from '../../../../features/customers/groups-field'
import {
  customerFormSchema,
  customerStateLabels,
  customerStates,
  toAddressForm,
} from '../../../../features/customers/model'
import type {
  Customer,
  CustomerForm as Values,
  CustomerInput,
} from '../../../../features/customers/model'
import { nameFields } from '../../../../features/customers/name-fields'
import { m } from '../../../../lib/text'

export function CustomerForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, CustomerInput, Customer>) {
  const canEdit = useCan('customers.edit')
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = useZodForm({ schema: customerFormSchema, values, record, serverError: error, onSubmit })
  const addresses = useFieldArray({ control, name: 'addresses', keyName: 'key' })
  const typed = useWatch({ control, name: 'addresses' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <div className="min-w-0 space-y-page">
          <FormSection title={m.contact()}>
            <div className="grid gap-4 sm:grid-cols-2">
              {nameFields().map(({ part, label }) => (
                <TextField
                  key={part}
                  label={label}
                  autoComplete="off"
                  error={errors[`${part}Name`]?.message}
                  {...register(`${part}Name`)}
                />
              ))}
              <TextField
                label="Email"
                type="email"
                autoComplete="off"
                error={errors.email?.message}
                {...register('email')}
              />
              <TextField
                label={m.phone_number()}
                type="tel"
                autoComplete="off"
                error={errors.phone?.message}
                {...register('phone')}
              />
            </div>
          </FormSection>
          <FormSection
            title={m.address()}
            description={m.customers_new_orders_start_with_default()}
          >
            {addresses.fields.map((address, index) => {
              const name =
                index === 0
                  ? m.customers_default_address()
                  : m.customers_address_number({ number: index + 1 })
              return (
                <fieldset
                  key={address.key}
                  className="grid min-w-0 gap-4 border-b border-divider pb-4"
                >
                  <legend className="sr-only">{name}</legend>
                  <div className="flex min-h-control items-center gap-2">
                    <p className="flex-1 text-sm font-medium">{name}</p>
                    {index > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => addresses.move(index, 0)}>
                        {m.customers_make_it_default()}
                      </Button>
                    )}
                    {addresses.fields.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={m.remove_name({ name: name.toLowerCase() })}
                        onClick={() => addresses.remove(index)}
                      >
                        <CloseIcon />
                      </Button>
                    )}
                  </div>
                  <AddressFields
                    register={(field) => register(`addresses.${index}.${field}`)}
                    errors={errors.addresses?.[index]}
                    value={typed[index] ?? toAddressForm(null)}
                    onChange={(fields) =>
                      setValue(
                        `addresses.${index}`,
                        { ...getValues(`addresses.${index}`), ...fields },
                        { shouldDirty: true },
                      )
                    }
                  />
                </fieldset>
              )
            })}
            <Button
              className="justify-self-start"
              onClick={() => addresses.append(toAddressForm(null))}
            >
              <PlusIcon />
              {m.customers_add_address()}
            </Button>
          </FormSection>
        </div>
        <div className="min-w-0 space-y-page">
          <FormSection title={m.account()}>
            <FormChoiceField
              label={m.status()}
              options={customerStates}
              labels={customerStateLabels}
              control={control}
              name="state"
            />
            <FormCheckboxField
              label={m.customers_agrees_to_marketing()}
              control={control}
              name="acceptsMarketing"
            />
          </FormSection>
          <FormSection
            title={m.customers_groups()}
            description={m.customers_groups_with_number_of_orders()}
          >
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <GroupsField
                  label={m.customers_groups()}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>
      </fieldset>
      <FormFooter
        needs="customers.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}

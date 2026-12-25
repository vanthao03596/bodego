import { useSuspenseQuery } from '@tanstack/react-query'
import { Controller } from 'react-hook-form'

import { CheckboxField, CheckboxGroup, ChoiceField, TextField } from '../../components/form-fields'
import { FormFooter, FormSection } from '../../components/record'
import { useCanEdit } from '../../lib/auth/auth'
import { useZodForm } from '../../lib/use-zod-form'
import { AddressFields } from './address-fields'
import { allGroupsQuery } from './api'
import { customerFormSchema, customerStateLabels, customerStates } from './model'
import type { CustomerForm as Values, CustomerInput } from './model'

interface CustomerFormProps {
  values: Values
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: CustomerInput,
    changes: Partial<CustomerInput>,
    reset: (saved: Values) => void,
  ) => void
}

export function CustomerForm({ values, submitLabel, saving, error, onSubmit }: CustomerFormProps) {
  const { data: groups } = useSuspenseQuery(allGroupsQuery)
  const canEdit = useCanEdit()
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({ schema: customerFormSchema, values, serverError: error, onSubmit })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <div className="min-w-0 space-y-6">
          <FormSection title="Contact">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="First name"
                autoComplete="off"
                error={errors.firstName?.message}
                {...register('firstName')}
              />
              <TextField
                label="Last name"
                autoComplete="off"
                error={errors.lastName?.message}
                {...register('lastName')}
              />
              <TextField
                label="Email"
                type="email"
                autoComplete="off"
                error={errors.email?.message}
                {...register('email')}
              />
              <TextField
                label="Phone"
                type="tel"
                autoComplete="off"
                error={errors.phone?.message}
                {...register('phone')}
              />
            </div>
          </FormSection>
          <FormSection title="Default address">
            <AddressFields
              register={(field) => register(`address.${field}`)}
              errors={errors.address}
            />
          </FormSection>
        </div>
        <div className="min-w-0 space-y-6">
          <FormSection title="Account">
            <Controller
              control={control}
              name="state"
              render={({ field: { onChange, ...field } }) => (
                <ChoiceField
                  label="Status"
                  options={customerStates}
                  labels={customerStateLabels}
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <CheckboxField label="Agreed to marketing" {...register('acceptsMarketing')} />
          </FormSection>
          <FormSection
            title="Groups"
            description="Groups with an order count also include everyone who reached it."
          >
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <CheckboxGroup
                  label="Groups"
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

import { useSuspenseQuery } from '@tanstack/react-query'
import { Controller, useFieldArray } from 'react-hook-form'

import { Button } from '../../components/button'
import {
  FormCheckboxField,
  CheckboxGroup,
  ChoiceField,
  TextField,
} from '../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../components/icons'
import { FormFooter, FormSection } from '../../components/record'
import { useCanEdit } from '../../lib/auth/auth'
import { useZodForm } from '../../lib/use-zod-form'
import { AddressFields } from './address-fields'
import { allGroupsQuery } from './api'
import { customerFormSchema, customerStateLabels, customerStates, toAddressForm } from './model'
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
  const addresses = useFieldArray({ control, name: 'addresses', keyName: 'key' })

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
          <FormSection title="Addresses" description="New orders start with the default address.">
            {addresses.fields.map((address, index) => {
              const name = index === 0 ? 'Default address' : `Address ${index + 1}`
              return (
                <fieldset
                  key={address.key}
                  className="grid min-w-0 gap-3 border-b border-gray-100 pb-4 dark:border-gray-800"
                >
                  <legend className="sr-only">{name}</legend>
                  <div className="flex min-h-8 items-center gap-2">
                    <p className="flex-1 text-sm font-medium">{name}</p>
                    {index > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => addresses.move(index, 0)}>
                        Make default
                      </Button>
                    )}
                    {addresses.fields.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${name.toLowerCase()}`}
                        onClick={() => addresses.remove(index)}
                      >
                        <CloseIcon />
                      </Button>
                    )}
                  </div>
                  <AddressFields
                    register={(field) => register(`addresses.${index}.${field}`)}
                    errors={errors.addresses?.[index]}
                  />
                </fieldset>
              )
            })}
            <Button
              size="sm"
              className="justify-self-start"
              onClick={() => addresses.append(toAddressForm(null))}
            >
              <PlusIcon />
              Add address
            </Button>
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
            <FormCheckboxField
              label="Agreed to marketing"
              control={control}
              name="acceptsMarketing"
            />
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

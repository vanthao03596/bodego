import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useBlocker, useRouter } from '@tanstack/react-router'
import { useId, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { z } from 'zod'

import { updateCustomer } from '../../../../api/customers'
import type { CustomerPatch } from '../../../../api/customers'
import { customerStatuses, customerTiers } from '../../../../api/types'
import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { ButtonLink } from '../../../../components/links'
import { inputStyles } from '../../../../components/styles'
import { Card, SelectField, Spinner } from '../../../../components/ui'
import { customerStatusLabels, customerTierLabels } from '../../../../lib/labels'
import { cn, errorMessage, isOneOf } from '../../../../lib/utils'

export const Route = createFileRoute('/_app/customers_/$customerId/edit')({
  component: EditCustomer,
})

const formSchema = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters.').max(80),
  email: z.email('Enter a valid email address.'),
  tier: z.enum(customerTiers),
  status: z.enum(customerStatuses),
})

type FormValues = z.infer<typeof formSchema>
type FieldErrors = Partial<Record<keyof FormValues, string>>

const fields = ['name', 'email', 'tier', 'status'] as const

function EditCustomer() {
  // Inherited from the parent route, which already loaded the customer.
  const { customerQueryOptions } = Route.useRouteContext()
  const { data: customer } = useSuspenseQuery(customerQueryOptions)
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const router = useRouter()

  const [values, setValues] = useState<FormValues>(() => ({
    name: customer.name,
    email: customer.email,
    tier: customer.tier,
    status: customer.status,
  }))
  const [errors, setErrors] = useState<FieldErrors>({})

  const save = useMutation({
    mutationFn: (patch: CustomerPatch) => updateCustomer(customer.id, patch),
    onSuccess: async () => {
      // Names and emails show up in orders and on the dashboard too, so every
      // query is invalidated. The ones on screen refetch before the mutation
      // settles, so the overview shows the saved values immediately.
      await queryClient.invalidateQueries()
      // The page title comes from loader data, so the loaders run again too.
      // They read the queries that were just refetched.
      await router.invalidate()
    },
  })
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = save.isPending || save.isSuccess

  const dirty = fields.some((field) => values[field] !== customer[field])

  // Intercepts in-app navigation (links, back button) and tab closes while
  // there are unsaved edits.
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !saving,
    enableBeforeUnload: () => dirty,
    withResolver: true,
  })

  const update = <TField extends keyof FormValues>(field: TField, value: FormValues[TField]) =>
    setValues((current) => ({ ...current, [field]: value }))

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = formSchema.safeParse(values)
    if (!parsed.success) {
      const { fieldErrors } = z.flattenError(parsed.error)
      setErrors(
        Object.fromEntries(fields.map((field) => [field, fieldErrors[field]?.[0]])),
      )
      return
    }

    setErrors({})
    // Leaving is UI work, so it goes in this call's callback rather than the
    // mutation's own `onSuccess`, which only keeps the cache correct.
    save.mutate(parsed.data, {
      onSuccess: () =>
        navigate({
          to: '/customers/$customerId',
          params: { customerId: customer.id },
          ignoreBlocker: true,
        }),
    })
  }

  return (
    <Card className="max-w-2xl p-5">
      <form onSubmit={onSubmit} noValidate className="grid gap-5">
        <fieldset disabled={saving} className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Name"
            value={values.name}
            error={errors.name}
            autoComplete="off"
            onChange={(value) => update('name', value)}
          />
          <TextField
            label="Email"
            type="email"
            value={values.email}
            error={errors.email}
            autoComplete="off"
            onChange={(value) => update('email', value)}
          />
          <SelectField
            label="Tier"
            value={values.tier}
            onChange={(event) => {
              if (isOneOf(customerTiers, event.target.value)) update('tier', event.target.value)
            }}
          >
            {customerTiers.map((tier) => (
              <option key={tier} value={tier}>
                {customerTierLabels[tier]}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Status"
            value={values.status}
            onChange={(event) => {
              if (isOneOf(customerStatuses, event.target.value)) update('status', event.target.value)
            }}
          >
            {customerStatuses.map((status) => (
              <option key={status} value={status}>
                {customerStatusLabels[status]}
              </option>
            ))}
          </SelectField>
        </fieldset>

        {save.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            Couldn't save: {errorMessage(save.error)}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <ButtonLink to="/customers/$customerId" params={{ customerId: customer.id }}>
            Cancel
          </ButtonLink>
          <Button type="submit" variant="primary" disabled={!dirty || saving}>
            {saving && <Spinner className="size-3.5" />}
            {saving ? 'Saving' : 'Save changes'}
          </Button>
        </div>
      </form>

      {blocker.status === 'blocked' && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          description="You've edited this customer but haven't saved. Leaving now loses those edits."
          cancelLabel="Keep editing"
          confirmLabel="Discard changes"
          onCancel={blocker.reset}
          onConfirm={blocker.proceed}
        />
      )}
    </Card>
  )
}

function TextField({
  label,
  value,
  error,
  type = 'text',
  autoComplete,
  onChange,
}: {
  label: string
  value: string
  error?: string
  type?: 'text' | 'email'
  autoComplete?: string
  onChange: (value: string) => void
}): ReactNode {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(inputStyles, 'aria-invalid:border-red-500')}
      />
      {error && (
        <p id={errorId} className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

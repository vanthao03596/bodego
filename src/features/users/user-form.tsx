import type { FormEvent, ReactNode } from 'react'

import { Button } from '../../components/button'
import { ChoiceField, FormError, TextField } from '../../components/form-fields'
import { Card, Spinner } from '../../components/ui'
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard'
import { useZodForm } from '../../lib/use-zod-form'
import {
  userInputSchema,
  userRoleLabels,
  userRoles,
  userStatusLabels,
  userStatuses,
} from './model'
import type { UserFormValues, UserInput, UserUpdate } from './model'

interface UserFormProps {
  initialValues: UserFormValues
  submitLabel: string
  /** Disables the form. Keep it true after a successful save until the page navigates away. */
  saving: boolean
  /** The failed save, if any. Field-level messages from the API show next to their fields. */
  error: Error | null
  /** A link back, written by the page so it stays type-checked against the route tree. */
  cancel: ReactNode
  /** `values` has every field, for a create; `changes` only the edited ones, for an update. */
  onSubmit: (values: UserInput, changes: UserUpdate) => void
}

/** Shared by the create and edit pages. The page owns the mutation and the navigation after it. */
export function UserForm({
  initialValues,
  submitLabel,
  saving,
  error,
  cancel,
  onSubmit,
}: UserFormProps) {
  const form = useZodForm(userInputSchema, initialValues, { serverError: error })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const valid = form.validate()
    if (valid) onSubmit(valid.values, valid.changes)
  }

  return (
    <Card className="max-w-2xl p-5">
      <form ref={form.formRef} onSubmit={submit} noValidate className="grid gap-5">
        <fieldset disabled={saving} className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Name"
            value={form.values.name}
            error={form.errors.name}
            autoComplete="off"
            onChange={(event) => form.setValue('name', event.target.value)}
          />
          <TextField
            label="Email"
            type="email"
            value={form.values.email}
            error={form.errors.email}
            autoComplete="off"
            onChange={(event) => form.setValue('email', event.target.value)}
          />
          <ChoiceField
            label="Role"
            options={userRoles}
            labels={userRoleLabels}
            value={form.values.role}
            error={form.errors.role}
            onValueChange={(role) => role && form.setValue('role', role)}
          />
          <ChoiceField
            label="Status"
            options={userStatuses}
            labels={userStatusLabels}
            value={form.values.status}
            error={form.errors.status}
            onValueChange={(status) => status && form.setValue('status', status)}
          />
        </fieldset>

        {error && <FormError error={error} />}

        <div className="flex justify-end gap-2">
          {cancel}
          <Button type="submit" variant="primary" disabled={!form.dirty || saving}>
            {saving && <Spinner className="size-3.5" />}
            {submitLabel}
          </Button>
        </div>
      </form>

      <UnsavedChangesGuard dirty={form.dirty} saving={saving} />
    </Card>
  )
}

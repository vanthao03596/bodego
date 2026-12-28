import { useSuspenseQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Controller } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ChoiceField, FormError, RecordField, TextField } from '../../../../components/form-fields'
import { Card, BusyLabel } from '../../../../components/ui'
import { UnsavedChangesGuard } from '../../../../components/unsaved-changes-guard'
import { useZodForm } from '../../../../lib/use-zod-form'
import { allRolesQuery } from '../../../../features/roles/api'
import { userInputSchema, userStatusLabels, userStatuses } from '../../../../features/users/model'
import type { UserFormValues, UserInput, UserUpdate } from '../../../../features/users/model'
import { t } from '../../../../lib/text'

interface UserFormProps {
  /** The user being edited, or blank values. Unedited fields follow it when it changes. */
  values: UserFormValues
  submitLabel: string
  /** Disables the form. Keep it true after a successful save until the page navigates away. */
  saving: boolean
  /** The failed save, if any. Field-level messages from the API show next to their fields. */
  error: Error | null
  emailHint?: string
  /** A link back, written by the page so it stays type-checked against the route tree. */
  cancel: ReactNode
  /** `values` has every field, for a create; `changes` only the edited ones, for an update. */
  onSubmit: (values: UserInput, changes: UserUpdate) => void
}

/** Shared by the create and edit pages. The page owns the mutation and the navigation after it. */
export function UserForm({
  values,
  submitLabel,
  saving,
  error,
  emailHint,
  cancel,
  onSubmit,
}: UserFormProps) {
  const { data: roles } = useSuspenseQuery(allRolesQuery)
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({ schema: userInputSchema, values, serverError: error, onSubmit })

  return (
    <Card className="p-card">
      <form onSubmit={submit} noValidate className="grid gap-4">
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          {/* Native inputs take `register`; a component with its own value and
              change props goes through `Controller`. */}
          <TextField
            label={t('Tên')}
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <TextField
            label="Email"
            type="email"
            hint={emailHint}
            autoComplete="off"
            error={errors.email?.message}
            {...register('email')}
          />
          <Controller
            control={control}
            name="roleId"
            render={({ field: { onChange, ...field }, fieldState }) => (
              <RecordField
                label={t('Vai trò // one')}
                options={roles.items}
                hint={roles.items.find(({ id }) => id === field.value)?.description}
                error={fieldState.error?.message}
                onValueChange={onChange}
                {...field}
                // A new one has no role yet.
                value={field.value || null}
                emptyLabel={field.value ? undefined : t('Chọn vai trò')}
              />
            )}
          />
          <Controller
            control={control}
            name="status"
            render={({ field: { onChange, ...field }, fieldState }) => (
              <ChoiceField
                label={t('Trạng thái')}
                options={userStatuses}
                labels={userStatusLabels}
                error={fieldState.error?.message}
                onValueChange={onChange}
                {...field}
              />
            )}
          />
        </fieldset>

        {error && <FormError error={error} />}

        <div className="flex justify-end gap-2">
          {cancel}
          <Button type="submit" variant="primary" disabled={!isDirty || saving}>
            <BusyLabel busy={saving}>{submitLabel}</BusyLabel>
          </Button>
        </div>
      </form>

      <UnsavedChangesGuard dirty={isDirty} saving={saving} />
    </Card>
  )
}

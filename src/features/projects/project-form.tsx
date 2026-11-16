import type { FormEvent, ReactNode } from 'react'

import { Button } from '../../components/button'
import { ChoiceField, FormError, SelectField, TextField } from '../../components/form-fields'
import { Card, Spinner } from '../../components/ui'
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard'
import { useZodForm } from '../../lib/use-zod-form'
import { projectInputSchema, projectStatusLabels, projectStatuses } from './model'
import type { ProjectFormValues, ProjectInput, ProjectOwner } from './model'

interface ProjectFormProps {
  initialValues: ProjectFormValues
  /** The users offered in the owner field. */
  owners: ReadonlyArray<ProjectOwner>
  submitLabel: string
  /** Disables the form. Keep it true after a successful save until the page navigates away. */
  saving: boolean
  /** The failed save, if any. Field-level messages from the API show next to their fields. */
  error: Error | null
  /** A link back, written by the page so it stays type-checked against the route tree. */
  cancel: ReactNode
  onSubmit: (values: ProjectInput) => void
}

/** Shared by the create and edit pages. The page owns the mutation and the navigation after it. */
export function ProjectForm({
  initialValues,
  owners,
  submitLabel,
  saving,
  error,
  cancel,
  onSubmit,
}: ProjectFormProps) {
  const form = useZodForm(projectInputSchema, initialValues, { serverError: error })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = form.validate()
    if (values) onSubmit(values)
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
            className="sm:col-span-2"
            onChange={(event) => form.setValue('name', event.target.value)}
          />
          <ChoiceField
            label="Status"
            options={projectStatuses}
            labels={projectStatusLabels}
            value={form.values.status}
            error={form.errors.status}
            onValueChange={(status) => status && form.setValue('status', status)}
          />
          {/* A reference field: the options are another resource's records, the value is an id. */}
          <SelectField
            label="Owner"
            value={form.values.ownerId ?? ''}
            error={form.errors.ownerId}
            onChange={(event) =>
              form.setValue('ownerId', event.target.value === '' ? null : Number(event.target.value))
            }
          >
            <option value="">Unassigned</option>
            {owners.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.name}
              </option>
            ))}
          </SelectField>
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

/**
 * The owner options for a form: the candidates, plus the project's current
 * owner when they're no longer one (an owner whose role changed, say), so the
 * field never shows a blank for a project that has an owner.
 */
export function ownerOptions(
  candidates: ReadonlyArray<ProjectOwner>,
  current: ProjectOwner | null,
): ReadonlyArray<ProjectOwner> {
  if (!current || candidates.some((candidate) => candidate.id === current.id)) return candidates
  return [current, ...candidates]
}

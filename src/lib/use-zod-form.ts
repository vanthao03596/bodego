import { useEffect, useRef, useState } from 'react'
import type { z } from 'zod'

import { ApiError } from './api/errors'

export type FieldErrors<TValues> = Partial<Record<keyof TValues & string, string>>

function isField<TValues extends object>(
  values: TValues,
  key: PropertyKey | undefined,
): key is keyof TValues & string {
  return typeof key === 'string' && key in values
}

/** Per-field messages from a failed request (a 409 or 422), limited to fields this form has. */
function serverFieldErrors<TValues extends object>(error: unknown, values: TValues) {
  const errors: FieldErrors<TValues> = {}
  if (!(error instanceof ApiError)) return errors
  for (const [field, message] of Object.entries(error.fieldErrors)) {
    if (isField(values, field)) errors[field] = message
  }
  return errors
}

/** The first message for each field, from a failed `safeParse`. */
function clientFieldErrors<TValues extends object>(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
  values: TValues,
) {
  const errors: FieldErrors<TValues> = {}
  for (const issue of issues) {
    const field = issue.path[0]
    if (isField(values, field) && !errors[field]) errors[field] = issue.message
  }
  return errors
}

interface UseZodFormOptions {
  /** The last failed submit. Its per-field messages (`ApiError.fieldErrors`) show next to the fields. */
  serverError?: unknown
}

/** What a valid form produces. */
interface Validated<TOutput> {
  /** Every field, parsed. For a create. */
  values: TOutput
  /**
   * Only the fields the user changed, parsed. For an update: sending the others
   * too would undo changes someone else saved while this form was open.
   */
  changes: Partial<TOutput>
}

/**
 * Minimal form state around a Zod schema: values, per-field errors and a dirty
 * flag. `validate()` returns the parsed output, or null after showing errors.
 *
 * Only the user's edits are kept as state; every other field shows its
 * `initialValues`, also when those change while the form is open (a background
 * refresh of the record, say).
 *
 * Messages come from `validate()` and from `serverError`, and only change on
 * submit: editing a field leaves its message in place until the next one. After
 * a failed submit, focus moves to the first element marked `aria-invalid` inside
 * the form `formRef` is attached to (the fields in `components/form-fields.tsx`
 * set it).
 *
 * Kept deliberately small; swap in a form library when a form outgrows it.
 */
export function useZodForm<TValues extends Record<string, unknown>, TOutput extends object>(
  schema: z.ZodType<TOutput, TValues>,
  initialValues: NoInfer<TValues>,
  { serverError }: UseZodFormOptions = {},
) {
  const formRef = useRef<HTMLFormElement>(null)
  const [edits, setEdits] = useState<Partial<TValues>>({})
  const values: TValues = { ...initialValues, ...edits }
  const [clientErrors, setClientErrors] = useState<FieldErrors<TValues>>({})
  // Bumped by each failed `validate()`, so focus moves even when the errors are unchanged.
  const [failedValidations, setFailedValidations] = useState(0)

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [failedValidations, serverError])

  // Compared with the latest `initialValues`, so a form whose record was just
  // saved and refetched is clean again.
  const isChanged = (field: keyof TValues) => !Object.is(values[field], initialValues[field])
  const dirty = Object.keys(edits).some(isChanged)

  const setValue = <TField extends keyof TValues>(field: TField, value: TValues[TField]) =>
    setEdits((current) => {
      const next = { ...current }
      // Typing the original value back undoes the edit.
      if (Object.is(value, initialValues[field])) delete next[field]
      else next[field] = value
      return next
    })

  const validate = (): Validated<TOutput> | null => {
    const result = schema.safeParse(values)
    if (result.success) {
      setClientErrors({})
      const changes: Partial<TOutput> = { ...result.data }
      for (const key in changes) if (!isChanged(key)) delete changes[key]
      return { values: result.data, changes }
    }
    setClientErrors(clientFieldErrors(result.error.issues, values))
    setFailedValidations((count) => count + 1)
    return null
  }

  return {
    formRef,
    values,
    errors: { ...serverFieldErrors(serverError, values), ...clientErrors },
    setValue,
    validate,
    dirty,
    reset: () => {
      setEdits({})
      setClientErrors({})
    },
  }
}

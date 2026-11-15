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

/**
 * Minimal form state around a Zod schema: values, per-field errors and a dirty
 * flag. `validate()` returns the parsed output, or null after showing errors.
 *
 * Messages come from `validate()` and from `serverError`, and only change on
 * submit: editing a field leaves its message in place until the next one. After
 * a failed submit, focus moves to the first element marked `aria-invalid` inside
 * the form `formRef` is attached to (the fields in `components/form-fields.tsx`
 * set it).
 *
 * Kept deliberately small; swap in a form library when a form outgrows it.
 */
export function useZodForm<TValues extends Record<string, unknown>, TOutput>(
  schema: z.ZodType<TOutput, TValues>,
  initialValues: NoInfer<TValues>,
  { serverError }: UseZodFormOptions = {},
) {
  const formRef = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState(initialValues)
  const [clientErrors, setClientErrors] = useState<FieldErrors<TValues>>({})
  // Bumped by each failed `validate()`, so focus moves even when the errors are unchanged.
  const [failedValidations, setFailedValidations] = useState(0)

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [failedValidations, serverError])

  const setValue = <TField extends keyof TValues>(field: TField, value: TValues[TField]) =>
    setValues((current) => ({ ...current, [field]: value }))

  const validate = (): TOutput | null => {
    const result = schema.safeParse(values)
    if (result.success) {
      setClientErrors({})
      return result.data
    }
    setClientErrors(clientFieldErrors(result.error.issues, values))
    setFailedValidations((count) => count + 1)
    return null
  }

  // Compared with the latest `initialValues`, so a form whose record was just
  // saved and refetched is clean again.
  const dirty = Object.keys(initialValues).some(
    (key) => !Object.is(values[key], initialValues[key]),
  )

  return {
    formRef,
    values,
    errors: { ...serverFieldErrors(serverError, values), ...clientErrors },
    setValue,
    validate,
    dirty,
    reset: () => {
      setValues(initialValues)
      setClientErrors({})
    },
  }
}

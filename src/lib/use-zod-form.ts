import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { useForm } from 'react-hook-form'
import type { FieldErrors, FieldValues, Path } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from './api/errors'
import { counted } from './format'
import { m } from './text'

/**
 * What forms say where a schema has no words of its own, so that `.max(100)` and `z.email()` need
 * none. Zod's own are for developers. A schema that gives a check a message keeps that one.
 */
z.config({
  customError: (issue) => {
    if (issue.code === 'too_big' && issue.origin === 'string') {
      return m.enter_up_to_characters({ max: counted(Number(issue.maximum)) })
    }
    if (issue.code === 'invalid_format' && issue.format === 'email') {
      return m.enter_valid_email_address()
    }
  },
})

interface UseZodFormOptions<TInput extends FieldValues, TOutput, TRecord> {
  schema: z.ZodType<TOutput, TInput>
  /** The record being edited, or blank values for a new one. Give every field a value. */
  values: NoInfer<TInput>
  /** The record that `values` come from, to notice when someone else changes it (`withSeen`). */
  record?: TRecord
  /** The last failed submit. Its per-field messages (`ApiError.fieldErrors`) show next to the fields. */
  serverError?: unknown
  /**
   * Runs once the values are valid. `values` has every field, parsed, for a
   * create. `changes` has only the ones the user edited, for an update: sending
   * the others too would undo changes someone else saved while this form was open.
   * A page that stays open after saving calls `reset` with what was saved, so
   * that the form no longer counts as edited. `opened` is `record` as it was
   * when the user began to edit.
   */
  onSubmit: (
    values: TOutput,
    changes: Partial<TOutput>,
    reset: (saved: NoInfer<TInput>) => void,
    opened: TRecord | undefined,
  ) => void
  /** Runs after a submit with mistakes, to open the part of the form that they are in. */
  onInvalid?: (errors: FieldErrors<TInput>) => void
}

/** What a form for creating and editing one kind of record takes. */
export interface RecordFormProps<TInput extends FieldValues, TOutput, TRecord> extends Pick<
  UseZodFormOptions<TInput, TOutput, TRecord>,
  'values' | 'record' | 'onSubmit'
> {
  submitLabel: string
  saving: boolean
  error: Error | null
}

/** `dirtyFields` mirrors the values: `true` for an edited field, nested for objects and arrays. */
function isDirty(entry: unknown): boolean {
  if (typeof entry === 'object' && entry !== null) return Object.values(entry).some(isDirty)
  return entry === true
}

/**
 * React Hook Form, set up the way every form in this app needs it:
 *
 * - The Zod schema validates, and types both the fields and the submitted values.
 * - Fields the user hasn't edited follow `values`, also when those change while
 *   the form is open (a background refresh of the record, say). Edits are kept.
 * - Per-field messages from the API show like any other error, and focus moves
 *   to the first one.
 *
 * Returns everything `useForm` does, so `register`, `Controller`, `useWatch` and
 * `useFieldArray` work as in its docs, plus `submit` for the `<form>` and
 * `discard`, which drops the edits and shows `values` again.
 */
export function useZodForm<
  TInput extends FieldValues,
  TOutput extends object,
  TRecord = undefined,
>({
  schema,
  values,
  record,
  serverError,
  onSubmit,
  onInvalid,
}: UseZodFormOptions<TInput, TOutput, TRecord>) {
  const form = useForm<TInput, unknown, TOutput>({
    resolver: zodResolver(schema),
    values,
    resetOptions: { keepDirtyValues: true },
  })
  const { getValues, handleSubmit, setError } = form
  // Read during render: React Hook Form only tracks the state that a render reads.
  const { dirtyFields } = form.formState

  // Follows `record` until the first edit. After that a refresh of the page must
  // not hide that the edits were made on older values. `formState.isDirty` won't
  // do: it's false for a moment when new `values` come in.
  const [opened, setOpened] = useState(record)
  if (!isDirty(dirtyFields) && opened !== record) setOpened(record)

  useEffect(() => {
    if (!(serverError instanceof ApiError)) return
    // Limited to the fields this form has; the message for the form as a whole
    // is up to the page (`FormError`).
    Object.entries(serverError.fieldErrors)
      .filter(([field]) => Object.hasOwn(getValues(), field))
      .forEach(([field, message], index) => {
        setError(field as Path<TInput>, { type: 'server', message }, { shouldFocus: index === 0 })
      })
  }, [serverError, getValues, setError])

  // Without the option, React Hook Form applies `resetOptions` here too.
  const reset = (to: TInput) => form.reset(to, { keepDirtyValues: false })

  const submit = (event: SyntheticEvent) =>
    void handleSubmit((output) => {
      const changes: Partial<TOutput> = { ...output }
      const dirty: Record<string, unknown> = dirtyFields
      for (const key in changes) if (!isDirty(dirty[key])) delete changes[key]
      onSubmit(output, changes, reset, opened)
    }, onInvalid)(event)

  return { ...form, submit, discard: () => reset(values) }
}

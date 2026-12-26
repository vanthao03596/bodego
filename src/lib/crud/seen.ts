import { ApiError } from '../api/errors'

/**
 * Adds what the changed fields were when the form was opened. If someone else
 * changed one since, the API saves nothing and answers with a conflict, instead
 * of undoing their work.
 *
 * `names` says what a field is called in the record, when that's something else.
 */
export function withSeen<TChanges extends object>(
  changes: TChanges,
  opened: object | undefined,
  names: Partial<Record<keyof TChanges, string>> = {},
): TChanges & { seen?: Record<string, unknown> } {
  if (!opened) return changes
  const fields = Object.keys(changes).map((field) => names[field as keyof TChanges] ?? field)
  const seen = Object.fromEntries(
    Object.entries(opened).filter(([field]) => fields.includes(field)),
  )
  return { ...changes, seen }
}

/** Whether a save was refused because of `seen`. */
export const isOutdated = (error: unknown) =>
  error instanceof ApiError && 'seen' in error.fieldErrors

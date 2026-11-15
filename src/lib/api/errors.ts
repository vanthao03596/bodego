/**
 * Every failed request rejects with an `ApiError`. `status` is the HTTP status,
 * or 0 when no usable response arrived (network failure, unexpected body).
 */
export class ApiError extends Error {
  readonly status: number
  /** Per-field messages from a validation error, keyed by field name. */
  readonly fieldErrors: Readonly<Record<string, string>>

  constructor(message: string, status: number, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}


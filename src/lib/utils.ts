export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

/** Narrows an untyped string (a `<select>` value, say) to one of a known set of literals. */
export function isOneOf<const T extends string>(
  values: ReadonlyArray<T>,
  value: string,
): value is T {
  return (values as ReadonlyArray<string>).includes(value)
}

export function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong.'
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

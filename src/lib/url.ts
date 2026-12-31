/** `URL.parse`, which iPhones have only known since the autumn of 2024. */
export function parseUrl(text: string, base?: string | URL) {
  try {
    return new URL(text, base)
  } catch {
    return null
  }
}

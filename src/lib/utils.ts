import { t } from './text'

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

export function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  return t('Đã xảy ra lỗi.')
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => (Array.from(part)[0] ?? '').toUpperCase())
    .join('')
}

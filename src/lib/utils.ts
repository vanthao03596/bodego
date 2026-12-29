import { m } from './text'

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

export function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  return m.something_went_wrong_sentence()
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => (Array.from(part)[0] ?? '').toUpperCase())
    .join('')
}

/** Text without accents and capitals, so that "ao thun" finds "Áo thun". */
export const plain = (text: string) =>
  text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().replaceAll(/đ/g, 'd')

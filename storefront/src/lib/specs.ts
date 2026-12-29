import { m } from '../paraglide/messages'
import type { Spec, SpecGroup } from './shop'

/** "Cotton, Linen", "1,5 kg" or "Có". `locale` is the shop's, for the numbers. */
export function specText({ values, number, unit, yes }: Spec, locale: string) {
  if (number !== null) {
    const text = number.toLocaleString(locale, { maximumFractionDigits: 2 })
    return [text, unit].filter(Boolean).join(' ')
  }
  if (yes !== null) return yes ? m.yes() : m.no()
  return values.join(', ')
}

/** At least this many are left out, or it isn't worth a press. */
const FEW = 3
const SHOWN = 6

/** The ones to show at first: the most important ones, and others to go with them. Null for all. */
export function firstSpecs(groups: ReadonlyArray<SpecGroup>) {
  const all = groups.flatMap(({ specs }) => specs)
  const important = all.filter(({ highlight }) => highlight)
  const others = all.filter(({ highlight }) => !highlight)
  const first = [...important, ...others.slice(0, Math.max(0, SHOWN - important.length))]
  return all.length - first.length < FEW ? null : new Set(first)
}

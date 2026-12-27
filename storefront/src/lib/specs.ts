import type { Spec, SpecGroup } from './shop'

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

/** "Cotton, Linen", "1,5 kg" or "Có". */
export function specText({ values, number: amount, unit, yes }: Spec) {
  if (amount !== null) return [number.format(amount), unit].filter(Boolean).join(' ')
  if (yes !== null) return yes ? 'Có' : 'Không'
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

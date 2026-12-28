import { familyNameFirst } from './address'

const family = { part: 'last', label: 'Họ' } as const
const given = { part: 'first', label: 'Tên' } as const

/** The two boxes for a name, in the order that people in the country say it. Without one, the shop's. */
export const nameFields = (country?: string) =>
  familyNameFirst(country) ? [family, given] : [given, family]

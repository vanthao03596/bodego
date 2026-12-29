import { familyNameFirst } from './address'
import { m } from '../../lib/text'

const family = { part: 'last', label: m.last_name() } as const
const given = { part: 'first', label: m.first_name() } as const

/** The two boxes for a name, in the order that people in the country say it. Without one, the shop's. */
export const nameFields = (country?: string) =>
  familyNameFirst(country) ? [family, given] : [given, family]

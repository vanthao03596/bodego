import { familyNameFirst } from './address'
import { t } from '../../lib/text'

const family = { part: 'last', label: t('Họ') } as const
const given = { part: 'first', label: t('Tên // of a person') } as const

/** The two boxes for a name, in the order that people in the country say it. Without one, the shop's. */
export const nameFields = (country?: string) =>
  familyNameFirst(country) ? [family, given] : [given, family]

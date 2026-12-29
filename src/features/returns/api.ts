import { z } from 'zod'

import { createSettings } from '../../lib/crud/settings'
import { wholeText } from '../../lib/money'
import { numberOf } from '../../lib/numbers'
import { t } from '../../lib/text'

const returnSettingsSchema = z.object({
  /** Whole days after the customer got it. 0: the shop promises nothing. */
  days: z.number().int(),
  /** Within these days customers can ask for a return or an exchange on the website. */
  online: z.boolean(),
})
export type ReturnSettings = z.infer<typeof returnSettingsSchema>

/** As many as the API takes. */
const MAX_DAYS = 365

/** Null while it's no number of days. Empty is none. */
export function daysOf(text: string) {
  const days = text.trim() === '' ? 0 : numberOf('whole', text)
  return days !== null && days >= 0 && days <= MAX_DAYS ? days : null
}

export const returnFormSchema = z.object({
  days: z.string().transform((text, context) => {
    const days = daysOf(text)
    if (days === null) {
      context.addIssue({
        code: 'custom',
        message: t('Nhập số ngày từ 0 đến {max}.', { max: MAX_DAYS }),
      })
    }
    return days ?? 0
  }),
  online: z.boolean(),
})

export const toReturnForm = ({ days, online }: ReturnSettings) => ({
  days: wholeText(days || null),
  online,
})

export const { query: returnSettingsQuery, save: saveReturnSettings } = createSettings(
  'return-settings',
  returnSettingsSchema,
)

import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { wholeText } from '../../lib/money'
import { numberOf } from '../../lib/numbers'
import { t } from '../../lib/text'

export const returnSettingsSchema = z.object({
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

export const returnSettingsQuery = queryOptions({
  queryKey: ['return-settings'],
  queryFn: ({ signal }) => http.get('/return-settings', returnSettingsSchema, { signal }),
})

/** `seen` is what the settings were when the form was opened. */
export const saveReturnSettings = mutationOptions({
  mutationFn: (body: Partial<ReturnSettings> & { seen?: Record<string, unknown> }) =>
    http.patch('/return-settings', returnSettingsSchema, { body }),
  onSuccess: async (saved, _body, _onMutateResult, { client }) => {
    await client.cancelQueries({ queryKey: returnSettingsQuery.queryKey })
    // Every parcel says until when it can be returned.
    await client.invalidateQueries()
    client.setQueryData(returnSettingsQuery.queryKey, saved)
  },
  onError: (error, _body, _onMutateResult, { client }) =>
    isOutdated(error) ? client.invalidateQueries(returnSettingsQuery) : undefined,
})

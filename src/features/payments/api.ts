import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { shopRegion } from '../../lib/region'
import { bankName } from './banks'
import { t } from '../../lib/text'

const paymentSettingsSchema = z.object({
  cod: z.boolean(),
  bankTransfer: z.boolean(),
  /** Through the payment gateway, which is a setting of the server. */
  online: z.boolean(),
  /** The bank's number in VietQR codes. They are only for amounts in đồng. */
  bankBin: z.string(),
  bankName: z.string(),
  bankAccount: z.string(),
  bankHolder: z.string(),
  /** Where to send a transfer, in the shop's own words. */
  transferGuide: z.string(),
})
export type PaymentSettings = z.infer<typeof paymentSettingsSchema>

/** Whether a transfer has a code to scan. Everywhere else customers read what to do. */
export const hasVietQR = () => shopRegion().region.currency === 'VND'

export const paymentFormSchema = z
  .object({
    cod: z.boolean(),
    bankTransfer: z.boolean(),
    online: z.boolean(),
    bankBin: z.string(),
    bankAccount: z.string().transform((text) => text.replaceAll(/[\s.-]/g, '')),
    bankHolder: z.string().trim(),
    transferGuide: z.string().trim().max(1000, t('Nhập tối đa 1000 ký tự.')),
  })
  .superRefine((form, context) => {
    const wrong = (field: keyof typeof form, message: string) =>
      context.addIssue({ code: 'custom', path: [field], message })
    if (!/^[0-9A-Za-z]{0,19}$/.test(form.bankAccount)) {
      wrong('bankAccount', t('Chỉ nhập chữ số hoặc chữ không dấu, tối đa 19 ký tự.'))
    }
    if (!form.bankTransfer) return
    if (!hasVietQR()) {
      if (form.transferGuide === '') {
        wrong('transferGuide', t('Viết cho khách biết chuyển tiền vào đâu.'))
      }
      return
    }
    if (form.bankBin === '') wrong('bankBin', t('Chọn ngân hàng nhận tiền.'))
    if (form.bankAccount === '') wrong('bankAccount', t('Nhập số tài khoản nhận tiền.'))
  })

export const toPaymentForm = ({ bankName: _name, ...settings }: PaymentSettings) => settings

export const paymentSettingsQuery = queryOptions({
  queryKey: ['payment-settings'],
  queryFn: ({ signal }) => http.get('/payment-settings', paymentSettingsSchema, { signal }),
})

/** `seen` is what the settings were when the form was opened. */
export const savePaymentSettings = mutationOptions({
  mutationFn: (changes: Partial<PaymentSettings> & { seen?: Record<string, unknown> }) =>
    http.patch('/payment-settings', paymentSettingsSchema, {
      body: {
        ...changes,
        ...(changes.bankBin !== undefined && { bankName: bankName(changes.bankBin) }),
      },
    }),
  onSuccess: async (saved, _changes, _onMutateResult, { client }) => {
    await client.cancelQueries({ queryKey: paymentSettingsQuery.queryKey })
    client.setQueryData(paymentSettingsQuery.queryKey, saved)
  },
  onError: (error, _changes, _onMutateResult, { client }) =>
    isOutdated(error) ? client.invalidateQueries(paymentSettingsQuery) : undefined,
})

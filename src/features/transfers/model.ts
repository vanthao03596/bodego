import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { dateText } from '../../lib/date-text'
import { variantName } from '../products/model'
import { t } from '../../lib/text'

export const transferStatuses = ['draft', 'in_transit', 'received', 'cancelled'] as const
export type TransferStatus = (typeof transferStatuses)[number]
export const transferStatusLabels: Record<TransferStatus, string> = {
  draft: t('Nháp'),
  in_transit: t('Đang chuyển'),
  received: t('Đã nhận'),
  cancelled: t('Đã hủy'),
}
export const transferStatusTones: Record<TransferStatus, BadgeTone> = {
  draft: 'gray',
  in_transit: 'amber',
  received: 'green',
  cancelled: 'gray',
}

export const transferSortKeys = ['createdAt', 'expectedOn'] as const
export type TransferSortKey = (typeof transferSortKeys)[number]

export const transferRowSchema = z.object({
  id: z.number().int(),
  /** Null: goods from a supplier. */
  from: z.string().nullable(),
  /** Null too when nobody said which one. */
  supplier: z.string().nullable(),
  to: z.string(),
  /** The purchase order that brought it. */
  purchaseOrderId: z.number().int().nullable(),
  reference: z.string(),
  status: z.enum(transferStatuses),
  /** YYYY-MM-DD */
  expectedOn: z.string().nullable(),
  quantity: z.number().int(),
  /** Into stock. Can be more than `quantity`, when a supplier sent extra. */
  received: z.number().int(),
  /** Arrived broken or wrong, and went into no stock. */
  rejected: z.number().int(),
  /** Aren't coming. */
  cancelled: z.number().int(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
})
export type TransferRow = z.infer<typeof transferRowSchema>

export const transferSchema = transferRowSchema.extend({
  fromLocationId: z.number().int().nullable(),
  toLocationId: z.number().int(),
  supplierId: z.number().int().nullable(),
  actor: z.string().nullable(),
  lines: z.array(
    z.object({
      id: z.number().int(),
      inventoryItemId: z.number().int(),
      /** Null when the product was deleted. */
      productTitle: z.string().nullable(),
      variantTitle: z.string().nullable(),
      sku: z.string().nullable(),
      quantity: z.number().int(),
      received: z.number().int(),
      rejected: z.number().int(),
      cancelled: z.number().int(),
      /** Still to come. */
      remaining: z.number().int(),
    }),
  ),
  /** What arrived when, or was given up on. The latest first. */
  receipts: z.array(
    z.object({
      id: z.number().int(),
      createdAt: z.string(),
      actor: z.string().nullable(),
      lines: z.array(
        z.object({
          lineId: z.number().int(),
          accepted: z.number().int(),
          rejected: z.number().int(),
          cancelled: z.number().int(),
          note: z.string(),
          /** What a unit cost before and after. Null when that didn't change, or for people who can't see it. */
          costBefore: z.number().int().nullable(),
          costAfter: z.number().int().nullable(),
        }),
      ),
    }),
  ),
})
export type Transfer = z.infer<typeof transferSchema>
export type TransferLine = Transfer['lines'][number]

export const supplierLabel = t('Nhà cung cấp // one')
/** Where the goods come from. */
export const originOf = ({ from, supplier }: Pick<TransferRow, 'from' | 'supplier'>) =>
  from ?? supplier ?? supplierLabel

export const transferLineName = ({ productTitle, variantTitle }: TransferLine) =>
  productTitle === null ? t('Sản phẩm đã xóa') : variantName(productTitle, variantTitle)

export const transferFormSchema = z
  .object({
    /** Empty for a supplier. */
    fromLocationId: z.string().transform((text) => Number(text) || null),
    supplierId: z.number().int().nullable(),
    toLocationId: z.coerce.number<string>().int().positive(t('Chọn một địa điểm.')),
    reference: z.string().trim().max(200, t('Nhập tối đa 200 ký tự.')),
    expectedOn: dateText(),
    items: z
      .array(
        z.object({
          inventoryItemId: z.number(),
          label: z.string(),
          quantity: z.string().transform((text, context) => {
            const quantity = Number(text || NaN)
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
              context.addIssue({ code: 'custom', message: t('Nhập số lượng.') })
            }
            return quantity
          }),
        }),
      )
      .min(1, t('Thêm ít nhất một sản phẩm.')),
  })
  .superRefine((form, context) => {
    if (form.fromLocationId === form.toLocationId) {
      context.addIssue({
        code: 'custom',
        path: ['toLocationId'],
        message: t('Chọn địa điểm khác với nơi gửi.'),
      })
    }
  })
  .transform(({ items, supplierId, ...rest }) => ({
    ...rest,
    supplierId: rest.fromLocationId === null ? supplierId : null,
    items: items.map(({ inventoryItemId, quantity }) => ({ inventoryItemId, quantity })),
  }))
export type TransferForm = z.input<typeof transferFormSchema>
export type TransferInput = z.output<typeof transferFormSchema> & {
  /** Nothing leaves yet. */
  draft: boolean
}

export const blankTransfer: TransferForm = {
  fromLocationId: '',
  supplierId: null,
  toLocationId: '',
  reference: '',
  expectedOn: '',
  items: [],
}

export const toTransferForm = (transfer: Transfer): TransferForm => ({
  fromLocationId: String(transfer.fromLocationId ?? ''),
  supplierId: transfer.supplierId,
  toLocationId: String(transfer.toLocationId),
  reference: transfer.reference,
  expectedOn: transfer.expectedOn ?? '',
  items: transfer.lines.map((line) => ({
    inventoryItemId: line.inventoryItemId,
    label: transferLineName(line),
    quantity: String(line.quantity),
  })),
})

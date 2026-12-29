import { z } from 'zod'
import { t } from '../../lib/text'

export const inventorySortKeys = ['product', 'sku', 'available', 'onHand'] as const
export type InventorySortKey = (typeof inventorySortKeys)[number]

export const stockRowSchema = z.object({
  id: z.number().int(),
  productId: z.number().int(),
  productTitle: z.string(),
  variantTitle: z.string(),
  sku: z.string(),
  oversell: z.boolean(),
  available: z.number().int(),
  committed: z.number().int(),
  unavailable: z.number().int(),
  onHand: z.number().int(),
  incoming: z.number().int(),
  /** Ordered in the last 30 days. */
  sold: z.number().int(),
})
export type StockRow = z.infer<typeof stockRowSchema>

/** For how many days the stock lasts at the speed of the last 30, or null if nothing sells. */
export const daysLeft = ({ available, sold }: Pick<StockRow, 'available' | 'sold'>) =>
  available <= 0 ? 0 : sold === 0 ? null : Math.floor((available * 30) / sold)

export const inventoryItemSchema = z.object({
  id: z.number().int(),
  productId: z.number().int(),
  productTitle: z.string(),
  variantTitle: z.string(),
  sku: z.string(),
  tracked: z.boolean(),
  levels: z.array(
    z.object({
      locationId: z.number().int(),
      location: z.string(),
      available: z.number().int(),
      committed: z.number().int(),
      unavailable: z.number().int(),
      onHand: z.number().int(),
      incoming: z.number().int(),
    }),
  ),
  /** The latest 100. */
  movements: z.array(
    z.object({
      id: z.number().int(),
      location: z.string(),
      state: z.string(),
      delta: z.number().int(),
      quantityAfter: z.number().int(),
      reason: z.string(),
      orderId: z.number().int().nullable(),
      orderNumber: z.string().nullable(),
      transferId: z.number().int().nullable(),
      actor: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
})
export type InventoryItem = z.infer<typeof inventoryItemSchema>

export const adjustmentReasons = [
  'received',
  'correction',
  'damaged',
  'theft_or_loss',
  'promotion',
  'manual_adjustment',
] as const
export type AdjustmentReason = (typeof adjustmentReasons)[number]
export const adjustmentReasonLabels: Record<AdjustmentReason, string> = {
  received: t('Nhận hàng // in the history'),
  correction: t('Kiểm kho'),
  damaged: t('Hư hỏng'),
  theft_or_loss: t('Mất hoặc thất lạc'),
  promotion: t('Khuyến mãi hoặc tặng'),
  manual_adjustment: t('Khác'),
}

export const stockCountsSchema = z.object({
  results: z.array(z.object({ id: z.number().int(), error: z.string().nullable() })),
})

export const setAsideReasons = [
  'quality_check',
  'damaged',
  'safety_stock',
  'reserved',
  'other',
] as const
export type SetAsideReason = (typeof setAsideReasons)[number]
export const setAsideReasonLabels: Record<SetAsideReason, string> = {
  quality_check: t('Chờ kiểm tra'),
  damaged: t('Hư hỏng'),
  safety_stock: t('Hàng dự phòng'),
  reserved: t('Giữ cho khách'),
  other: t('Khác'),
}

const movementReasons: Record<string, string> = {
  ...adjustmentReasonLabels,
  ...setAsideReasonLabels,
  initial: t('Nhập kho lần đầu'),
  opening_balance: t('Tồn đầu kỳ'),
  order_created: t('Đặt hàng // in the history'),
  order_fulfilled: t('Giao hàng // in the history'),
  order_cancelled: t('Hủy đơn hàng'),
  order_edited: t('Sửa đơn hàng'),
  restock: t('Trả lại kho'),
  exchange_held: t('Giữ để đổi hàng'),
  exchange_dropped: t('Thôi giữ để đổi hàng'),
  tracking_resumed: t('Bật lại theo dõi tồn kho'),
  transfer_sent: t('Gửi chuyển kho'),
  transfer_received: t('Nhận chuyển kho'),
  transfer_cancelled: t('Hủy chuyển kho'),
}
/** The API may add reasons; those show in a readable form too. */
export const movementReason = (reason: string) =>
  movementReasons[reason] ?? reason.replaceAll('_', ' ')

export const locationSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  priority: z.number().int(),
  /** Customers can collect orders here. */
  pickup: z.boolean(),
})
export type Location = z.infer<typeof locationSchema>

export const locationInputSchema = z.object({
  name: z.string().trim().min(1, t('Nhập tên.')).max(80, t('Nhập tối đa 80 ký tự.')),
  priority: z
    .string()
    .trim()
    .min(1, t('Nhập một số.'))
    .transform(Number)
    .pipe(
      z
        .number(t('Nhập số nguyên.'))
        .int(t('Nhập số nguyên.'))
        .min(0, t('Nhập từ 0 trở lên.'))
        .max(1000, t('Nhập tối đa 1.000.')),
    ),
  pickup: z.boolean(),
})
export type LocationInput = z.output<typeof locationInputSchema>

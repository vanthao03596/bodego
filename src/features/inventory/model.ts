import { z } from 'zod'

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
  received: 'Nhận hàng',
  correction: 'Kiểm kho',
  damaged: 'Hư hỏng',
  theft_or_loss: 'Mất hoặc thất lạc',
  promotion: 'Khuyến mãi hoặc tặng',
  manual_adjustment: 'Khác',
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
  quality_check: 'Chờ kiểm tra',
  damaged: 'Hư hỏng',
  safety_stock: 'Hàng dự phòng',
  reserved: 'Giữ cho khách',
  other: 'Khác',
}

const movementReasons: Record<string, string> = {
  ...adjustmentReasonLabels,
  ...setAsideReasonLabels,
  initial: 'Nhập kho lần đầu',
  opening_balance: 'Tồn đầu kỳ',
  order_created: 'Đặt hàng',
  order_fulfilled: 'Giao hàng',
  order_cancelled: 'Hủy đơn hàng',
  order_edited: 'Sửa đơn hàng',
  restock: 'Trả lại kho',
  exchange_held: 'Giữ để đổi hàng',
  exchange_dropped: 'Thôi giữ để đổi hàng',
  tracking_resumed: 'Bật lại theo dõi tồn kho',
  transfer_sent: 'Gửi chuyển kho',
  transfer_received: 'Nhận chuyển kho',
  transfer_cancelled: 'Hủy chuyển kho',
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
  name: z.string().trim().min(1, 'Nhập tên.').max(80, 'Nhập tối đa 80 ký tự.'),
  priority: z
    .string()
    .trim()
    .min(1, 'Nhập một số.')
    .transform(Number)
    .pipe(
      z
        .number('Nhập số nguyên.')
        .int('Nhập số nguyên.')
        .min(0, 'Nhập từ 0 trở lên.')
        .max(1000, 'Nhập tối đa 1.000.'),
    ),
  pickup: z.boolean(),
})

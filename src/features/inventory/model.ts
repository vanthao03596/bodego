import { z } from 'zod'
import { m } from '../../lib/text'

export const inventorySortKeys = ['product', 'sku', 'available', 'onHand'] as const
export type InventorySortKey = (typeof inventorySortKeys)[number]

export const stockRowSchema = z.object({
  id: z.number().int(),
  productTitle: z.string(),
  variantTitle: z.string(),
  sku: z.string(),
  available: z.number().int(),
  committed: z.number().int(),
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
  received: m.inventory_goods_received(),
  correction: m.stock_count(),
  damaged: m.inventory_damaged(),
  theft_or_loss: m.inventory_lost_or_missing(),
  promotion: m.inventory_promotion_or_gift(),
  manual_adjustment: m.other(),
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
  quality_check: m.inventory_waiting_for_check(),
  damaged: m.inventory_damaged(),
  safety_stock: m.inventory_safety_stock(),
  reserved: m.inventory_kept_for_customer(),
  other: m.other(),
}

const movementReasons: Record<string, string> = {
  ...adjustmentReasonLabels,
  ...setAsideReasonLabels,
  initial: m.inventory_first_stock(),
  order_created: m.inventory_ordered(),
  order_fulfilled: m.inventory_shipped(),
  order_unfulfilled: m.shipment_cancelled(),
  order_cancelled: m.order_cancelled(),
  order_edited: m.inventory_order_edited(),
  order_moved: m.inventory_order_moved(),
  restock: m.inventory_put_back_in_stock(),
  exchange_held: m.inventory_kept_for_exchange(),
  exchange_dropped: m.inventory_no_longer_kept_for_exchange(),
  tracking_resumed: m.inventory_stock_tracking_turned_on_again(),
  transfer_sent: m.inventory_transfer_sent(),
  transfer_received: m.inventory_transfer_received(),
  transfer_cancelled: m.inventory_transfer_cancelled(),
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
  name: z.string().trim().min(1, m.enter_name()).max(80),
  priority: z
    .string()
    .trim()
    .min(1, m.enter_number())
    .transform(Number)
    .pipe(
      z
        .number(m.inventory_enter_whole_number())
        .int(m.inventory_enter_whole_number())
        .min(0, m.inventory_enter_0_or_more())
        .max(1000, m.inventory_enter_up_to_1000()),
    ),
  pickup: z.boolean(),
})
export type LocationInput = z.output<typeof locationInputSchema>

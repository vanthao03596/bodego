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
})
export type StockRow = z.infer<typeof stockRowSchema>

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
  received: 'Received',
  correction: 'Stock count',
  damaged: 'Damaged',
  theft_or_loss: 'Stolen or lost',
  promotion: 'Promotion or donation',
  manual_adjustment: 'Other',
}

export const setAsideReasons = [
  'quality_check',
  'damaged',
  'safety_stock',
  'reserved',
  'other',
] as const
export type SetAsideReason = (typeof setAsideReasons)[number]
export const setAsideReasonLabels: Record<SetAsideReason, string> = {
  quality_check: 'To be checked',
  damaged: 'Damaged',
  safety_stock: 'Safety stock',
  reserved: 'Kept for someone',
  other: 'Other',
}

const movementReasons: Record<string, string> = {
  ...adjustmentReasonLabels,
  ...setAsideReasonLabels,
  initial: 'First stock',
  opening_balance: 'Opening balance',
  order_created: 'Ordered',
  order_fulfilled: 'Shipped',
  order_cancelled: 'Order cancelled',
  order_edited: 'Order changed',
  restock: 'Returned to stock',
  transfer_sent: 'Transfer sent',
  transfer_received: 'Transfer received',
  transfer_cancelled: 'Transfer cancelled',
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
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Keep it under 80 characters.'),
  priority: z
    .number('Enter a number.')
    .int('Enter a whole number.')
    .min(0, 'Enter 0 or more.')
    .max(1000, 'Enter at most 1000.'),
  pickup: z.boolean(),
})
